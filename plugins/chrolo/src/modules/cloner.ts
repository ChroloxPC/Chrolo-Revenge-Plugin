import {
    delay,
    getChannelStore,
    getEmojiStore,
    getGuildChannelStore,
    getGuildRoleStore,
    getGuildStore,
    getRestAPI,
} from "../lib/discord";

export interface CloneOptions {
    deleteChannels?: boolean;
    deleteRoles?: boolean;
    deleteEmojis?: boolean;
    cloneRoles?: boolean;
    cloneChannels?: boolean;
    cloneEmojis?: boolean;
    updateInfo?: boolean;
}

async function fetchAsDataUri(url: string): Promise<string | null> {
    try {
        const res = await fetch(url);
        const blob = await res.blob();
        return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch {
        return null;
    }
}

function getGuildChannelsList(guildId: string): any[] {
    const gcs = getGuildChannelStore();
    const cs = getChannelStore();

    if (cs?.getMutableGuildChannelsForGuild) {
        const map = cs.getMutableGuildChannelsForGuild(guildId);
        if (map && typeof map === "object") {
            return Object.values(map);
        }
    }

    const raw = gcs?.getChannels?.(guildId);
    if (!raw || typeof raw !== "object") return [];

    const seen = new Map<string, any>();
    for (const key of Object.keys(raw)) {
        const list = raw[key];
        if (!Array.isArray(list)) continue;
        for (const item of list) {
            const ch = item?.channel ?? item;
            if (ch?.id && ch.guild_id === guildId) {
                seen.set(ch.id, ch);
            }
        }
    }
    return Array.from(seen.values());
}

function getGuildRolesList(guildId: string): any[] {
    const grs = getGuildRoleStore();
    const gs = getGuildStore();

    const sorted = grs?.getSortedRoles?.(guildId);
    if (Array.isArray(sorted)) return sorted;

    const map = grs?.getRoles?.(guildId) ?? gs?.getGuild?.(guildId)?.roles;
    if (map && typeof map === "object") {
        return Object.values(map);
    }
    return [];
}

class ServerClonerRunner {
    running = false;
    stopped = false;
    logs: string[] = [];
    private listeners = new Set<() => void>();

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

    stop() {
        this.stopped = true;
        this.log("Stop signal received. Halting cloner...");
    }

    async cloneServer(sourceGuildId: string, targetGuildId: string, options: CloneOptions = {}): Promise<string> {
        if (this.running) return "Server cloner is already running.";
        const GuildStore = getGuildStore();
        const RestAPI = getRestAPI();

        const sourceGuild = GuildStore?.getGuild?.(sourceGuildId);
        const targetGuild = GuildStore?.getGuild?.(targetGuildId);

        if (!sourceGuild) throw new Error("Source server not found in cache.");
        if (!targetGuild) throw new Error("Target server not found in cache.");
        if (!RestAPI?.post || !RestAPI?.del || !RestAPI?.patch) {
            throw new Error("RestAPI unavailable.");
        }

        this.running = true;
        this.stopped = false;
        this.logs = [];

        const opts = {
            deleteChannels: options.deleteChannels !== false,
            deleteRoles: options.deleteRoles !== false,
            deleteEmojis: options.deleteEmojis === true,
            cloneRoles: options.cloneRoles !== false,
            cloneChannels: options.cloneChannels !== false,
            cloneEmojis: options.cloneEmojis === true,
            updateInfo: options.updateInfo === true,
        };

        const roleMapping = new Map<string, string>();
        let created = 0;
        let failed = 0;

        try {
            this.log(`Cloning: ${sourceGuild.name} -> ${targetGuild.name}`);

            // 1. Cleanup target server
            if (opts.deleteChannels) {
                const targetChannels = getGuildChannelsList(targetGuildId);
                for (const ch of targetChannels) {
                    if (this.stopped) break;
                    try {
                        await RestAPI.del({ url: `/channels/${ch.id}` });
                        this.log(`Deleted channel: ${ch.name}`);
                        await delay(2500);
                    } catch (e: any) {
                        failed++;
                        this.log(`Failed delete channel ${ch.name}: ${e?.message || e}`);
                    }
                }
            }

            if (opts.deleteRoles && !this.stopped) {
                const targetRoles = getGuildRolesList(targetGuildId).filter(
                    (r: any) => r.name !== "@everyone" && !r.managed && r.id !== targetGuildId
                );
                for (const role of targetRoles) {
                    if (this.stopped) break;
                    try {
                        await RestAPI.del({ url: `/guilds/${targetGuildId}/roles/${role.id}` });
                        this.log(`Deleted role: ${role.name}`);
                        await delay(2500);
                    } catch (e: any) {
                        failed++;
                        this.log(`Failed delete role ${role.name}: ${e?.message || e}`);
                    }
                }
            }

            if (opts.deleteEmojis && !this.stopped) {
                const targetEmojis = getEmojiStore()?.getGuildEmoji?.(targetGuildId) || [];
                for (const emoji of targetEmojis) {
                    if (this.stopped) break;
                    try {
                        await RestAPI.del({ url: `/guilds/${targetGuildId}/emojis/${emoji.id}` });
                        this.log(`Deleted emoji: ${emoji.name}`);
                        await delay(2500);
                    } catch {
                        failed++;
                    }
                }
            }

            // 2. Clone roles
            roleMapping.set(sourceGuildId, targetGuildId);
            if (opts.cloneRoles && !this.stopped) {
                this.log("Cloning roles...");
                const sourceRoles = getGuildRolesList(sourceGuildId)
                    .filter((r: any) => r.name !== "@everyone" && !r.managed && r.id !== sourceGuildId)
                    .sort((a: any, b: any) => (b.position ?? 0) - (a.position ?? 0));

                for (const role of sourceRoles) {
                    if (this.stopped) break;
                    try {
                        const res = await RestAPI.post({
                            url: `/guilds/${targetGuildId}/roles`,
                            body: {
                                name: role.name,
                                color: role.color ?? 0,
                                hoist: Boolean(role.hoist),
                                mentionable: Boolean(role.mentionable),
                                permissions: role.permissions?.toString?.() ?? "0",
                            },
                        });
                        const newRole = res?.body ?? res;
                        if (newRole?.id) roleMapping.set(role.id, newRole.id);
                        created++;
                        this.log(`Created role: ${role.name}`);
                        await delay(2500);
                    } catch (e: any) {
                        failed++;
                        this.log(`Failed role ${role.name}: ${e?.message || e}`);
                    }
                }
            }

            // 3. Clone categories and channels
            if (opts.cloneChannels && !this.stopped) {
                this.log("Cloning categories & channels...");
                const sourceChannels = getGuildChannelsList(sourceGuildId);
                const categories = sourceChannels
                    .filter((c: any) => c.type === 4)
                    .sort((a: any, b: any) => (a.position ?? 0) - (b.position ?? 0));
                const children = sourceChannels
                    .filter((c: any) => c.type !== 4)
                    .sort((a: any, b: any) => (a.position ?? 0) - (b.position ?? 0));

                const categoryMapping = new Map<string, string>();

                const mapOverwrites = (ch: any) => {
                    const overwrites = ch.permissionOverwrites || ch.permission_overwrites;
                    if (!overwrites) return undefined;
                    const list = Array.isArray(overwrites) ? overwrites : Object.values(overwrites);
                    return list
                        .map((ow: any) => {
                            const targetId = ow.type === 0 ? roleMapping.get(ow.id) : ow.id;
                            if (!targetId) return null;
                            return {
                                id: targetId,
                                type: ow.type,
                                allow: ow.allow?.toString?.() ?? "0",
                                deny: ow.deny?.toString?.() ?? "0",
                            };
                        })
                        .filter(Boolean);
                };

                for (const cat of categories) {
                    if (this.stopped) break;
                    try {
                        const res = await RestAPI.post({
                            url: `/guilds/${targetGuildId}/channels`,
                            body: {
                                name: cat.name,
                                type: 4,
                                position: cat.position,
                                permission_overwrites: mapOverwrites(cat),
                            },
                        });
                        const newCat = res?.body ?? res;
                        if (newCat?.id) categoryMapping.set(cat.id, newCat.id);
                        created++;
                        this.log(`Created category: ${cat.name}`);
                        await delay(2500);
                    } catch (e: any) {
                        failed++;
                        this.log(`Failed category ${cat.name}: ${e?.message || e}`);
                    }
                }

                for (const ch of children) {
                    if (this.stopped) break;
                    try {
                        // Restrict to standard creatable channel types (0=text, 2=voice, 5=announcement, 13=stage, 15=forum)
                        const supportedType = [0, 2, 5, 13, 15].includes(ch.type) ? ch.type : 0;
                        await RestAPI.post({
                            url: `/guilds/${targetGuildId}/channels`,
                            body: {
                                name: ch.name,
                                type: supportedType,
                                topic: ch.topic || undefined,
                                nsfw: Boolean(ch.nsfw),
                                rate_limit_per_user: ch.rateLimitPerUser ?? ch.rate_limit_per_user ?? 0,
                                bitrate: supportedType === 2 ? Math.min(ch.bitrate || 64000, 96000) : undefined,
                                user_limit: supportedType === 2 ? ch.userLimit ?? ch.user_limit ?? 0 : undefined,
                                parent_id: ch.parent_id ? categoryMapping.get(ch.parent_id) : undefined,
                                position: ch.position,
                                permission_overwrites: mapOverwrites(ch),
                            },
                        });
                        created++;
                        this.log(`Created channel: ${ch.name}`);
                        await delay(2500);
                    } catch (e: any) {
                        failed++;
                        this.log(`Failed channel ${ch.name}: ${e?.message || e}`);
                    }
                }
            }

            // 4. Clone emojis
            if (opts.cloneEmojis && !this.stopped) {
                this.log("Cloning emojis...");
                const sourceEmojis = getEmojiStore()?.getGuildEmoji?.(sourceGuildId) || [];
                for (const emoji of sourceEmojis) {
                    if (this.stopped) break;
                    try {
                        const ext = emoji.animated ? "gif" : "png";
                        const url = `https://cdn.discordapp.com/emojis/${emoji.id}.${ext}`;
                        const dataUri = await fetchAsDataUri(url);
                        if (!dataUri) continue;
                        await RestAPI.post({
                            url: `/guilds/${targetGuildId}/emojis`,
                            body: {
                                name: emoji.name,
                                image: dataUri,
                            },
                        });
                        created++;
                        this.log(`Created emoji: ${emoji.name}`);
                        await delay(4000);
                    } catch (e: any) {
                        failed++;
                        this.log(`Failed emoji ${emoji.name}: ${e?.message || e}`);
                    }
                }
            }

            // 5. Clone server name & icon
            if (opts.updateInfo && !this.stopped) {
                try {
                    const body: Record<string, any> = { name: sourceGuild.name };
                    if (sourceGuild.icon) {
                        const ext = sourceGuild.icon.startsWith("a_") ? "gif" : "png";
                        const iconUrl = `https://cdn.discordapp.com/icons/${sourceGuild.id}/${sourceGuild.icon}.${ext}?size=512`;
                        const dataUri = await fetchAsDataUri(iconUrl);
                        if (dataUri) body.icon = dataUri;
                    }
                    await RestAPI.patch({ url: `/guilds/${targetGuildId}`, body });
                    this.log("Updated target server name/icon.");
                } catch (e: any) {
                    failed++;
                    this.log(`Failed server info update: ${e?.message || e}`);
                }
            }

            const summary = this.stopped
                ? `Cloner stopped (${created} created, ${failed} failed).`
                : `Cloning complete! Created ${created} items (${failed} failed).`;
            this.log(summary);
            return summary;
        } finally {
            this.running = false;
        }
    }
}

export const serverCloner = new ServerClonerRunner();
