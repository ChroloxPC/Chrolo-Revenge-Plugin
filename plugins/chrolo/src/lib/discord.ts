import { findByProps, findByStoreName } from "@vendetta/metro";
import { showToast } from "@vendetta/ui/toasts";
import { logger } from "@vendetta";

let _UserStore: any;
let _ChannelStore: any;
let _GuildStore: any;
let _GuildChannelStore: any;
let _GuildRoleStore: any;
let _EmojiStore: any;
let _MessageStore: any;
let _RestAPI: any;
let _messageUtil: any;
let _uploadModule: any;

export function getUserStore() {
    return (_UserStore ??= findByStoreName("UserStore"));
}

export function getChannelStore() {
    return (_ChannelStore ??= findByStoreName("ChannelStore"));
}

export function getGuildStore() {
    return (_GuildStore ??= findByStoreName("GuildStore"));
}

export function getGuildChannelStore() {
    return (_GuildChannelStore ??= findByStoreName("GuildChannelStore"));
}

export function getGuildRoleStore() {
    return (_GuildRoleStore ??= findByStoreName("GuildRoleStore"));
}

export function getEmojiStore() {
    return (_EmojiStore ??= findByStoreName("EmojiStore"));
}

export function getMessageStore() {
    return (_MessageStore ??= findByStoreName("MessageStore"));
}

export function getRestAPI() {
    return (_RestAPI ??= findByProps("getAPIBaseURL") || findByProps("get", "post", "del"));
}

export function getMessageUtil() {
    return (_messageUtil ??= findByProps("sendBotMessage"));
}

export function getUploadModule() {
    return (_uploadModule ??= findByProps("uploadFiles") || findByProps("upload"));
}

export function getCurrentUser() {
    return getUserStore()?.getCurrentUser?.() ?? null;
}

export function getCurrentUserId(): string | undefined {
    return getCurrentUser()?.id;
}

function assertRestSuccess(res: any): any {
    if (res && typeof res === "object" && (res.ok === false || (typeof res.status === "number" && res.status >= 400))) {
        const detail = res?.body?.message || res?.text || `HTTP ${res.status}`;
        const err: any = new Error(String(detail));
        err.status = res.status;
        err.body = res.body;
        throw err;
    }
    return res?.body ?? res;
}

export async function sendChannelMessage(
    channelId: string,
    content: string,
    replyMessageId?: string
): Promise<any> {
    const mu = getMessageUtil();
    const RestAPI = getRestAPI();
    const nonce = `${Date.now()}${Math.floor(Math.random() * 1000)
        .toString()
        .padStart(3, "0")}`;
    let lastErr: any = null;

    if (RestAPI?.post) {
        if (replyMessageId) {
            try {
                const res = await RestAPI.post({
                    url: `/channels/${channelId}/messages`,
                    body: {
                        content,
                        nonce,
                        tts: false,
                        allowed_mentions: { parse: ["users"], replied_user: true },
                        message_reference: {
                            type: 0,
                            channel_id: channelId,
                            message_id: replyMessageId,
                            fail_if_not_exists: false,
                        },
                    },
                });
                return assertRestSuccess(res);
            } catch (e) {
                lastErr = e;
                logger.warn("RestAPI reply send failed, retrying plain channel message:", e);
            }
        }

        // Plain send via RestAPI (runs directly when replyMessageId isn't set, or when reply reference fails in servers)
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const res = await RestAPI.post({
                    url: `/channels/${channelId}/messages`,
                    body: {
                        content,
                        nonce: `${Date.now()}${attempt}`,
                        tts: false,
                        allowed_mentions: { parse: ["users"] },
                    },
                });
                return assertRestSuccess(res);
            } catch (e: any) {
                lastErr = e;
                const retryAfter = Number(e?.body?.retry_after ?? 0);
                if (attempt === 0 && (e?.status === 429 || retryAfter > 0) && retryAfter <= 8) {
                    await delay(Math.ceil((retryAfter + 0.2) * 1000));
                    continue;
                }
                break;
            }
        }
    }

    if (mu?.sendMessage) {
        try {
            const msgObj = {
                content,
                tts: false,
                invalidEmojis: [],
                validNonShortcutEmojis: [],
            };
            const res = replyMessageId
                ? await mu.sendMessage(channelId, msgObj, void 0, {
                      nonce,
                      messageReference: {
                          channel_id: channelId,
                          message_id: replyMessageId,
                      },
                  })
                : await mu.sendMessage(channelId, msgObj, void 0, { nonce });
            if (res !== undefined) return res;
        } catch (e) {
            lastErr = e;
            logger.warn("messageUtil.sendMessage fallback failed:", e);
        }
    }

    if (lastErr) {
        throw lastErr;
    }
    if (!RestAPI?.post) {
        throw new Error("Discord RestAPI module unavailable.");
    }
}

export function sendEphemeral(channelId: string, content: string): void {
    const mu = getMessageUtil();
    if (mu?.sendBotMessage) {
        mu.sendBotMessage(channelId, content);
        return;
    }
    showToast(content.slice(0, 120));
}

export async function deleteMessage(channelId: string, messageId: string): Promise<void> {
    const RestAPI = getRestAPI();
    if (!RestAPI?.del) return;
    await RestAPI.del({
        url: `/channels/${channelId}/messages/${messageId}`,
    });
}

export async function addReaction(channelId: string, messageId: string, rawEmoji: string): Promise<void> {
    const RestAPI = getRestAPI();
    if (!RestAPI?.put) return;

    let formatted = rawEmoji.trim();
    const customMatch = formatted.match(/^<a?:(\w+):(\d+)>$/);
    if (customMatch) {
        formatted = `${customMatch[1]}:${customMatch[2]}`;
    } else {
        formatted = encodeURIComponent(formatted);
    }

    await RestAPI.put({
        url: `/channels/${channelId}/messages/${messageId}/reactions/${formatted}/@me`,
    });
}

export async function sendDirectMessage(userId: string, content: string): Promise<void> {
    const RestAPI = getRestAPI();
    if (!RestAPI?.post) throw new Error("RestAPI unavailable");

    const dmRes = await RestAPI.post({
        url: "/users/@me/channels",
        body: { recipient_id: userId },
    });
    const dmChannelId = dmRes?.body?.id ?? dmRes?.id;
    if (!dmChannelId) throw new Error("Could not open DM channel");

    await sendChannelMessage(dmChannelId, content);
}

export async function sendTyping(channelId: string): Promise<void> {
    const RestAPI = getRestAPI();
    if (!RestAPI?.post) return;
    await RestAPI.post({ url: `/channels/${channelId}/typing` }).catch(() => {});
}

export function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface DetectedChannel {
    id: string;
    name: string;
    type: number;
    position: number;
}

export interface DetectedGuild {
    id: string;
    name: string;
    channels: DetectedChannel[];
}

export function getDetectedGuilds(): DetectedGuild[] {
    const gs = getGuildStore();
    const gcs = getGuildChannelStore();
    const cs = getChannelStore();

    const guildMap = new Map<string, any>();
    const rawGuilds = gs?.getGuilds?.();
    if (rawGuilds) {
        const vals = rawGuilds instanceof Map ? Array.from(rawGuilds.values()) : Object.values(rawGuilds);
        for (const g of vals as any[]) {
            if (g?.id) guildMap.set(String(g.id), g);
        }
    }
    if (guildMap.size === 0 && typeof gs?.getGuildIds === "function") {
        for (const gid of gs.getGuildIds() || []) {
            const g = gs?.getGuild?.(gid);
            if (g?.id) guildMap.set(String(g.id), g);
        }
    }

    const out: DetectedGuild[] = [];
    for (const [guildId, g] of guildMap.entries()) {
        const rawList: any[] = [];
        const mutable = cs?.getMutableGuildChannelsForGuild?.(guildId);
        if (mutable && typeof mutable === "object") {
            const vals = mutable instanceof Map ? Array.from(mutable.values()) : Object.values(mutable);
            rawList.push(...vals);
        } else {
            const grouped = gcs?.getChannels?.(guildId);
            if (grouped && typeof grouped === "object") {
                for (const key of Object.keys(grouped)) {
                    const arr = grouped[key];
                    if (!Array.isArray(arr)) continue;
                    for (const item of arr) {
                        rawList.push(item?.channel ?? item);
                    }
                }
            }
        }

        const seenCh = new Map<string, DetectedChannel>();
        for (const ch of rawList) {
            if (!ch?.id) continue;
            const typeNum = Number(ch.type ?? 0);
            // Keep standard text / announcement channels (0 = GUILD_TEXT, 5 = GUILD_ANNOUNCEMENT)
            if (typeNum !== 0 && typeNum !== 5) continue;
            const id = String(ch.id);
            if (!seenCh.has(id)) {
                seenCh.set(id, {
                    id,
                    name: String(ch.name || id),
                    type: typeNum,
                    position: Number(ch.position ?? 0),
                });
            }
        }

        const channels = Array.from(seenCh.values()).sort((a, b) => {
            const aExact = a.name.toLowerCase() === "general" ? 0 : a.name.toLowerCase().includes("general") ? 1 : 2;
            const bExact = b.name.toLowerCase() === "general" ? 0 : b.name.toLowerCase().includes("general") ? 1 : 2;
            if (aExact !== bExact) return aExact - bExact;
            if (a.position !== b.position) return a.position - b.position;
            return a.name.localeCompare(b.name);
        });

        out.push({
            id: guildId,
            name: String(g.name || `Server ${guildId}`),
            channels,
        });
    }

    return out.sort((a, b) => a.name.localeCompare(b.name));
}
