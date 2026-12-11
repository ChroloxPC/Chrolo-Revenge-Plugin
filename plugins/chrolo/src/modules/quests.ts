import { getCurrentUserId, getRestAPI } from "../lib/discord";

export type QuestTaskType =
    | "WATCH_VIDEO"
    | "WATCH_VIDEO_ON_MOBILE"
    | "PLAY_ON_DESKTOP"
    | "PLAY_ON_XBOX"
    | "PLAY_ON_PLAYSTATION"
    | "STREAM_ON_DESKTOP"
    | "PLAY_ACTIVITY"
    | "ACHIEVEMENT_IN_ACTIVITY";

export interface QuestItem {
    id: string;
    traffic_metadata_raw?: string | null;
    traffic_metadata_sealed?: string | null;
    config: {
        application: { id: string; name: string };
        messages: { quest_name?: string };
        expires_at: string;
        rewards_config?: { platforms?: number[] };
        task_config?: { tasks: Record<string, { target: number }> };
        task_config_v2?: { tasks: Record<string, { target: number }> };
    };
    user_status?: {
        enrolled_at?: string | null;
        completed_at?: string | null;
        claimed_at?: string | null;
        progress?: Record<string, { value: number }>;
    } | null;
}

const SUPPORTED_TASKS: QuestTaskType[] = [
    "WATCH_VIDEO",
    "WATCH_VIDEO_ON_MOBILE",
    "PLAY_ON_DESKTOP",
    "PLAY_ON_XBOX",
    "PLAY_ON_PLAYSTATION",
    "STREAM_ON_DESKTOP",
    "PLAY_ACTIVITY",
    "ACHIEVEMENT_IN_ACTIVITY",
];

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
        this.logs = [line, ...this.logs].slice(0, 100);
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

    private isExpired(q: QuestItem): boolean {
        return Date.now() > new Date(q.config.expires_at).getTime();
    }

    private isCompleted(q: QuestItem): boolean {
        return Boolean(q.user_status?.completed_at);
    }

    private hasClaimed(q: QuestItem): boolean {
        return Boolean(q.user_status?.claimed_at);
    }

    private getTasks(q: QuestItem): Record<string, { target: number }> {
        return (q.config.task_config_v2 || q.config.task_config)?.tasks || {};
    }

    async fetchQuests(includeExcluded = false): Promise<QuestItem[]> {
        const RestAPI = getRestAPI();
        if (!RestAPI?.get) throw new Error("RestAPI unavailable");
        const res = await RestAPI.get({ url: "/quests/@me" });
        const body = res?.body ?? res;
        if (body?.quest_enrollment_blocked_until) {
            throw new Error(`Quest enrollment blocked until ${body.quest_enrollment_blocked_until}`);
        }
        const quests: QuestItem[] = Array.isArray(body?.quests) ? [...body.quests] : [];
        if (includeExcluded && Array.isArray(body?.excluded_quests)) {
            for (const ex of body.excluded_quests) {
                if (!ex?.id) continue;
                try {
                    const exRes = await RestAPI.get({ url: `/quests/${ex.id}` });
                    const cfg = exRes?.body ?? exRes;
                    if (cfg?.application) {
                        quests.push({
                            id: ex.id,
                            config: cfg,
                            user_status: null,
                        });
                    }
                } catch {
                    // skip unreachable excluded quest
                }
            }
        }
        return quests;
    }

    filterValid(quests: QuestItem[]): QuestItem[] {
        return quests.filter((q) => !this.isCompleted(q) && !this.isExpired(q));
    }

    filterClaimable(quests: QuestItem[]): QuestItem[] {
        return quests.filter((q) => this.isCompleted(q) && !this.hasClaimed(q));
    }

    stopAll() {
        this.stopped = true;
        this.running = false;
        for (const cancel of this.abortHandles) cancel();
        this.abortHandles.clear();
        this.log("Stopped Quest runner.");
    }

    private async enroll(quest: QuestItem, isAndroid: boolean): Promise<void> {
        const RestAPI = getRestAPI();
        const res = await RestAPI.post({
            url: `/quests/${quest.id}/enroll`,
            body: {
                location: isAndroid ? 12 : 11,
                is_targeted: false,
                metadata_sealed: null,
                traffic_metadata_raw: quest.traffic_metadata_raw ?? null,
                traffic_metadata_sealed: quest.traffic_metadata_sealed ?? null,
            },
        });
        quest.user_status = res?.body ?? res;
    }

    async claimReward(quest: QuestItem): Promise<boolean> {
        const RestAPI = getRestAPI();
        const name = quest.config.messages?.quest_name || quest.config.application?.name || quest.id;
        if (!this.isCompleted(quest) || this.hasClaimed(quest)) return false;

        try {
            const platform = quest.config.rewards_config?.platforms?.[0] ?? 0;
            const res = await RestAPI.post({
                url: `/quests/${quest.id}/claim-reward`,
                body: {
                    platform,
                    location: 11,
                    is_targeted: false,
                    metadata_raw: null,
                    metadata_sealed: null,
                    traffic_metadata_raw: quest.traffic_metadata_raw ?? null,
                    traffic_metadata_sealed: quest.traffic_metadata_sealed ?? null,
                },
            });
            quest.user_status = res?.body ?? res;
            this.log(`[${name}] Claimed reward!`);
            return true;
        } catch (err: any) {
            const body = err?.body ?? err;
            if (body?.captcha_key || body?.captcha_sitekey) {
                this.log(`[${name}] Captcha required — claim this reward manually in Discord Quests tab.`);
            } else {
                this.log(`[${name}] Claim failed: ${err?.message || "Unknown error"}`);
            }
            return false;
        }
    }

    async claimAllRewards(): Promise<string> {
        this.log("Checking for completed unclaimed quests...");
        try {
            const all = await this.fetchQuests(false);
            const claimable = this.filterClaimable(all);
            if (claimable.length === 0) {
                this.log("No unclaimed completed quests found.");
                return "No unclaimed completed quests.";
            }
            let claimed = 0;
            for (const q of claimable) {
                if (await this.claimReward(q)) claimed++;
                await this.sleep(1000).catch(() => {});
            }
            return `Claimed ${claimed}/${claimable.length} quest reward(s).`;
        } catch (e: any) {
            this.log(`Claim check failed: ${e?.message || e}`);
            return `Claim failed: ${e?.message || e}`;
        }
    }

    async runAllValid(): Promise<string> {
        if (this.running) return "Quest runner is already active.";
        this.running = true;
        this.stopped = false;
        this.log("Fetching active quests...");

        try {
            const all = await this.fetchQuests(false);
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
        const name = quest.config.messages?.quest_name || quest.config.application?.name || quest.id;
        const tasks = this.getTasks(quest);
        const isAndroid = Boolean(tasks.WATCH_VIDEO_ON_MOBILE) && !Boolean(tasks.WATCH_VIDEO);

        if (!quest.user_status?.enrolled_at) {
            this.log(`[${name}] Enrolling (${isAndroid ? "Mobile" : "Desktop"})...`);
            try {
                await this.enroll(quest, isAndroid);
            } catch (e: any) {
                this.log(`[${name}] Enroll failed: ${e?.message || e}`);
                return;
            }
        } else {
            this.log(`[${name}] Already enrolled.`);
        }

        const taskName = SUPPORTED_TASKS.find((k) => tasks[k] != null);
        if (!taskName) {
            this.log(`[${name}] Unsupported quest task type.`);
            return;
        }

        const secondsNeeded = tasks[taskName].target;
        const secondsDone = quest.user_status?.progress?.[taskName]?.value ?? 0;

        switch (taskName) {
            case "WATCH_VIDEO":
            case "WATCH_VIDEO_ON_MOBILE":
                await this.runVideo(quest, name, secondsNeeded, secondsDone);
                break;
            case "PLAY_ON_DESKTOP":
            case "PLAY_ON_XBOX":
            case "PLAY_ON_PLAYSTATION":
                await this.runPlayPlatform(quest, name, secondsNeeded, taskName);
                break;
            case "PLAY_ACTIVITY":
                await this.runPlayActivity(quest, name, secondsNeeded, taskName);
                break;
            case "ACHIEVEMENT_IN_ACTIVITY":
                await this.runAchievementInActivity(quest, name, secondsNeeded);
                break;
            case "STREAM_ON_DESKTOP":
                this.log(`[${name}] Stream quests require Discord Desktop app.`);
                break;
        }
    }

    private async runVideo(quest: QuestItem, name: string, secondsNeeded: number, initialDone: number) {
        const RestAPI = getRestAPI();
        const maxFuture = 10;
        const speed = 7;
        const intervalSec = 7;
        const enrolledAt = quest.user_status?.enrolled_at
            ? new Date(quest.user_status.enrolled_at).getTime()
            : Date.now();
        let secondsDone = initialDone;
        let completed = false;

        this.log(`[${name}] Spoofing video (${secondsDone}/${secondsNeeded}s)...`);

        while (!this.stopped) {
            const maxAllowed = Math.floor((Date.now() - enrolledAt) / 1000) + maxFuture;
            const diff = maxAllowed - secondsDone;
            const timestamp = secondsDone + speed;

            if (diff >= speed) {
                try {
                    const res = await RestAPI.post({
                        url: `/quests/${quest.id}/video-progress`,
                        body: { timestamp: Math.min(secondsNeeded, timestamp + Math.random()) },
                    });
                    const body = res?.body ?? res;
                    completed = body?.completed_at != null;
                    secondsDone = Math.min(secondsNeeded, timestamp);
                    this.log(`[${name}] Video progress: ${Math.floor(secondsDone)}/${secondsNeeded}s`);
                    if (completed) break;
                } catch (e: any) {
                    this.log(`[${name}] Video error: ${e?.message || e}`);
                }
            }

            if (timestamp >= secondsNeeded) break;
            await this.sleep(intervalSec * 1000).catch(() => {});
        }

        if (!completed && !this.stopped) {
            await RestAPI.post({
                url: `/quests/${quest.id}/video-progress`,
                body: { timestamp: secondsNeeded },
            }).catch(() => {});
        }
        if (!this.stopped) {
            this.log(`[${name}] Video quest completed!`);
        }
    }

    private async runPlayPlatform(quest: QuestItem, name: string, secondsNeeded: number, taskName: string) {
        const RestAPI = getRestAPI();
        const appId = quest.config.application.id;
        const appName = quest.config.application.name;
        const intervalSec = 20;

        this.log(`[${name}] Spoofing game "${appName}" (${taskName})...`);

        while (!this.isCompleted(quest) && !this.stopped) {
            const secondsDone = quest.user_status?.progress?.[taskName]?.value ?? 0;
            try {
                const res = await RestAPI.post({
                    url: `/quests/${quest.id}/heartbeat`,
                    body: { application_id: appId, terminal: false },
                });
                quest.user_status = res?.body ?? res;
                const updatedDone = quest.user_status?.progress?.[taskName]?.value ?? secondsDone;
                const minsLeft = Math.max(0, Math.ceil((secondsNeeded - updatedDone) / 60));
                this.log(`[${name}] ${appName}: ${updatedDone}/${secondsNeeded}s (~${minsLeft}m left)`);
                if (this.isCompleted(quest) || updatedDone >= secondsNeeded) break;
            } catch (e: any) {
                this.log(`[${name}] Heartbeat error: ${e?.message || e}`);
            }
            await this.sleep(intervalSec * 1000).catch(() => {});
        }

        if (!this.stopped) {
            const res = await RestAPI.post({
                url: `/quests/${quest.id}/heartbeat`,
                body: { application_id: appId, terminal: true },
            }).catch(() => null);
            if (res) quest.user_status = res?.body ?? res;
            this.log(`[${name}] Quest completed!`);
        }
    }

    private async runPlayActivity(quest: QuestItem, name: string, secondsNeeded: number, taskName: string) {
        const RestAPI = getRestAPI();
        const appName = quest.config.application.name;
        const selfId = getCurrentUserId() || "1";
        const streamKey = `call:${selfId}:${selfId}`;
        const intervalSec = 20;

        this.log(`[${name}] Spoofing activity "${appName}"...`);

        while (!this.isCompleted(quest) && !this.stopped) {
            const secondsDone = quest.user_status?.progress?.[taskName]?.value ?? 0;
            try {
                const res = await RestAPI.post({
                    url: `/quests/${quest.id}/heartbeat`,
                    body: { stream_key: streamKey, terminal: false },
                });
                quest.user_status = res?.body ?? res;
                const updatedDone = quest.user_status?.progress?.[taskName]?.value ?? secondsDone;
                const minsLeft = Math.max(0, Math.ceil((secondsNeeded - updatedDone) / 60));
                this.log(`[${name}] Activity: ${updatedDone}/${secondsNeeded}s (~${minsLeft}m left)`);
                if (this.isCompleted(quest) || updatedDone >= secondsNeeded) break;
            } catch (e: any) {
                this.log(`[${name}] Activity error: ${e?.message || e}`);
            }
            await this.sleep(intervalSec * 1000).catch(() => {});
        }

        if (!this.stopped) {
            const res = await RestAPI.post({
                url: `/quests/${quest.id}/heartbeat`,
                body: { stream_key: streamKey, terminal: true },
            }).catch(() => null);
            if (res) quest.user_status = res?.body ?? res;
            this.log(`[${name}] Activity quest completed!`);
        }
    }

    private async runAchievementInActivity(quest: QuestItem, name: string, target: number) {
        const RestAPI = getRestAPI();
        const appId = quest.config.application.id;
        const appName = quest.config.application.name;

        this.log(`[${name}] Authorizing activity "${appName}"...`);

        try {
            const authRes = await RestAPI.post({
                url: `/oauth2/authorize?response_type=code&client_id=${encodeURIComponent(appId)}&scope=${encodeURIComponent("identify applications.commands applications.entitlements")}&state=`,
                body: {
                    permissions: "0",
                    authorize: true,
                    integration_type: 1,
                    location_context: { guild_id: "10000", channel_id: "10000", channel_type: 10000 },
                },
            });
            const location = (authRes?.body ?? authRes)?.location;
            let authCode: string | null = null;
            if (location) {
                const qMatch = String(location).match(/[?&]code=([^&]+)/);
                authCode = qMatch ? decodeURIComponent(qMatch[1]) : null;
            }
            if (!authCode) {
                this.log(`[${name}] No OAuth code returned for ${appName}.`);
                return;
            }

            const referrer = `https://${appId}.discordsays.com/`;
            const tokenRes = await fetch(`https://${appId}.discordsays.com/.proxy/acf/authorize`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Discord-Quest-ID": quest.id,
                    Referer: referrer,
                },
                body: JSON.stringify({ code: authCode }),
            });
            const tokenData = await tokenRes.json().catch(() => ({}));
            const token = tokenData?.token;
            if (!token) {
                this.log(`[${name}] Failed to obtain activity auth token.`);
                return;
            }

            const progRes = await fetch(`https://${appId}.discordsays.com/.proxy/acf/quest/progress`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Auth-Token": token,
                    "X-Discord-Quest-ID": quest.id,
                    Referer: referrer,
                },
                body: JSON.stringify({ progress: target }),
            });

            if (progRes.ok) {
                this.log(`[${name}] Achievement quest completed!`);
            } else {
                this.log(`[${name}] Activity progress returned HTTP ${progRes.status}.`);
            }

            // Deauthorize OAuth token
            const tokensRes = await RestAPI.get({ url: "/oauth2/tokens" }).catch(() => null);
            const list: any[] = tokensRes?.body ?? tokensRes ?? [];
            const match = Array.isArray(list) ? list.find((t) => t?.application?.id === appId) : null;
            if (match?.id) {
                await RestAPI.del({ url: `/oauth2/tokens/${match.id}` }).catch(() => {});
            }
        } catch (e: any) {
            this.log(`[${name}] Achievement quest error: ${e?.message || e}`);
        }
    }
}

export const questRunner = new QuestRunner();
