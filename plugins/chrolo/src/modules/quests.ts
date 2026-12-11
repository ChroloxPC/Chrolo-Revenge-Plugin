import { getRestAPI } from "../lib/discord";

export interface QuestItem {
    id: string;
    config: {
        application: { id: string; name: string };
        messages: { quest_name?: string };
        expires_at: string;
        task_config?: { tasks: Record<string, { target: number }> };
        task_config_v2?: { tasks: Record<string, { target: number }> };
    };
    user_status?: {
        enrolled_at?: string | null;
        completed_at?: string | null;
        claimed_at?: string | null;
        progress?: Record<string, { value: number }>;
    };
}

class QuestRunner {
    running = false;
    stopped = false;
    logs: string[] = [];
    private listeners = new Set<() => void>();
    private abortHandles = new Set<() => void>();

    subscribe(fn: () => void): () => void {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    }

    private emit() {
        for (const fn of this.listeners) fn();
    }

    private log(msg: string) {
        const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
        this.logs = [line, ...this.logs].slice(0, 80);
        this.emit();
    }

    private sleep(ms: number): Promise<void> {
        return new Promise((resolve, reject) => {
            if (this.stopped) return reject(new Error("Stopped"));
            const cancel = () => {
                clearTimeout(timer);
                reject(new Error("Stopped"));
            };
            const timer = setTimeout(() => {
                this.abortHandles.delete(cancel);
                resolve();
            }, ms);
            this.abortHandles.add(cancel);
        });
    }

    async fetchQuests(): Promise<QuestItem[]> {
        const RestAPI = getRestAPI();
        if (!RestAPI?.get) throw new Error("RestAPI unavailable");
        const res = await RestAPI.get({ url: "/quests/@me" });
        const body = res?.body ?? res;
        return Array.isArray(body?.quests) ? body.quests : [];
    }

    filterValid(quests: QuestItem[]): QuestItem[] {
        const now = Date.now();
        return quests.filter((q) => {
            const expired = now > new Date(q.config.expires_at).getTime();
            const completed = Boolean(q.user_status?.completed_at);
            return !expired && !completed;
        });
    }

    stopAll() {
        this.stopped = true;
        this.running = false;
        for (const cancel of this.abortHandles) cancel();
        this.abortHandles.clear();
        this.log("Stopped quest runner.");
    }

    async runAllValid(): Promise<string> {
        if (this.running) return "Quest runner is already active.";
        this.running = true;
        this.stopped = false;
        this.log("Fetching active quests...");

        try {
            const all = await this.fetchQuests();
            const valid = this.filterValid(all);
            if (valid.length === 0) {
                this.log("No incomplete active quests found.");
                this.running = false;
                return "No incomplete active quests found.";
            }

            this.log(`Found ${valid.length} active quest(s).`);
            for (const q of valid) {
                if (this.stopped) break;
                await this.processQuest(q);
            }
            this.running = false;
            return "Quest run finished.";
        } catch (err: any) {
            this.log(`Fatal error: ${err?.message || err}`);
            this.running = false;
            return `Quest run failed: ${err?.message || err}`;
        }
    }

    private async processQuest(quest: QuestItem) {
        const RestAPI = getRestAPI();
        const name = quest.config.messages?.quest_name || quest.config.application?.name || quest.id;

        if (!quest.user_status?.enrolled_at) {
            this.log(`[${name}] Enrolling...`);
            try {
                const enrollRes = await RestAPI.post({
                    url: `/quests/${quest.id}/enroll`,
                    body: { location: 11, is_targeted: false, metadata_raw: null },
                });
                quest.user_status = enrollRes?.body ?? enrollRes;
            } catch (e: any) {
                this.log(`[${name}] Enroll failed: ${e?.message || e}`);
                return;
            }
        }

        const tasks = (quest.config.task_config || quest.config.task_config_v2)?.tasks || {};
        const playKey = Object.keys(tasks).find((k) => k === "PLAY_ON_DESKTOP");
        const videoKey = Object.keys(tasks).find((k) =>
            ["WATCH_VIDEO", "WATCH_VIDEO_ON_MOBILE"].includes(k)
        );

        if (videoKey) {
            await this.runVideo(quest, name, tasks[videoKey].target, videoKey);
        } else if (playKey) {
            await this.runPlay(quest, name, tasks[playKey].target, playKey);
        } else {
            this.log(`[${name}] Unsupported quest task type.`);
        }
    }

    private async runVideo(quest: QuestItem, name: string, target: number, taskKey: string) {
        const RestAPI = getRestAPI();
        let current = quest.user_status?.progress?.[taskKey]?.value || 0;
        this.log(`[${name}] Running video task (${current}/${target}s)...`);

        while (current < target && !this.stopped) {
            current = Math.min(target, current + 7);
            try {
                const res = await RestAPI.post({
                    url: `/quests/${quest.id}/video-progress`,
                    body: { timestamp: current + Math.random() },
                });
                const body = res?.body ?? res;
                if (body?.completed_at) {
                    this.log(`[${name}] COMPLETED!`);
                    return;
                }
                this.log(`[${name}] Progress ${Math.floor(current)}/${target}s`);
                await this.sleep(2000);
            } catch (e: any) {
                if (e?.message === "Stopped") return;
                this.log(`[${name}] Video error: ${e?.message || e}`);
                await this.sleep(5000).catch(() => {});
            }
        }

        if (current >= target && !this.stopped) {
            await RestAPI.post({
                url: `/quests/${quest.id}/video-progress`,
                body: { timestamp: target },
            }).catch(() => {});
            this.log(`[${name}] Completed target timestamp.`);
        }
    }

    private async runPlay(quest: QuestItem, name: string, target: number, taskKey: string) {
        const RestAPI = getRestAPI();
        const appId = quest.config.application.id;
        let current = quest.user_status?.progress?.[taskKey]?.value || 0;
        this.log(`[${name}] Running play heartbeat (${current}/${target}s)...`);

        while (current < target && !this.stopped) {
            try {
                const res = await RestAPI.post({
                    url: `/quests/${quest.id}/heartbeat`,
                    body: { application_id: appId, terminal: false },
                });
                const body = res?.body ?? res;
                const progressVal = body?.user_status?.progress?.[taskKey]?.value;
                current = typeof progressVal === "number" ? progressVal : current + 30;
                this.log(`[${name}] Heartbeat ${current}/${target}s`);

                if (current >= target) {
                    await RestAPI.post({
                        url: `/quests/${quest.id}/heartbeat`,
                        body: { application_id: appId, terminal: true },
                    });
                    this.log(`[${name}] COMPLETED!`);
                    return;
                }
                await this.sleep(30000);
            } catch (e: any) {
                if (e?.message === "Stopped") return;
                this.log(`[${name}] Heartbeat error: ${e?.message || e}`);
                await this.sleep(5000).catch(() => {});
            }
        }
    }
}

export const questRunner = new QuestRunner();
