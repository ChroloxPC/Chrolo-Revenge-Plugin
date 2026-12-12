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

export function base64ToBytes(base64: string): Uint8Array {
    const clean = base64.replace(/[^A-Za-z0-9+/=]/g, "");
    const len = clean.length;
    if (!len) return new Uint8Array(0);
    if (len % 4 === 1) return new Uint8Array(0);
    const pad = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
    const out = new Uint8Array(Math.max(0, Math.floor((len * 3) / 4 - pad)));
    const table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let p = 0;
    for (let i = 0; i < len; i += 4) {
        const a = table.indexOf(clean[i]);
        const b = table.indexOf(clean[i + 1]);
        const c = clean[i + 2] === "=" ? 0 : table.indexOf(clean[i + 2]);
        const d = clean[i + 3] === "=" ? 0 : table.indexOf(clean[i + 3]);
        const n = (a << 18) | (b << 12) | (c << 6) | d;
        out[p++] = (n >> 16) & 0xff;
        if (clean[i + 2] !== "=" && p < out.length) out[p++] = (n >> 8) & 0xff;
        if (clean[i + 3] !== "=" && p < out.length) out[p++] = n & 0xff;
    }
    return out;
}

export interface ChannelImagePayload {
    content?: string;
    filename: string;
    mimeType: string;
    bytes?: Uint8Array;
    base64?: string;
    sourceUrl?: string;
    replyMessageId?: string;
}

export async function sendChannelImage(channelId: string, opts: ChannelImagePayload): Promise<any> {
    const RestAPI = getRestAPI();
    if (!RestAPI?.post) {
        if (opts.sourceUrl) {
            return await sendChannelMessage(
                channelId,
                opts.content ? `${opts.content}\n${opts.sourceUrl}` : opts.sourceUrl,
                opts.replyMessageId
            );
        }
        throw new Error("Discord RestAPI module unavailable.");
    }

    const rawBytes = opts.bytes || (opts.base64 ? base64ToBytes(opts.base64) : undefined);
    const caption = opts.content || "";
    let lastErr: any = null;

    // 1. Presigned attachment upload (works cleanly on Android RN without data: URI FormData quirks)
    if (rawBytes && rawBytes.byteLength > 0) {
        try {
            const prep = assertRestSuccess(
                await RestAPI.post({
                    url: `/channels/${channelId}/attachments`,
                    body: {
                        files: [{ filename: opts.filename, file_size: rawBytes.byteLength, id: "1" }],
                    },
                })
            );
            const slot = prep?.attachments?.[0];
            if (slot?.upload_url && slot?.upload_filename) {
                const putRes = await fetch(slot.upload_url, {
                    method: "PUT",
                    headers: { "Content-Type": opts.mimeType },
                    body: rawBytes as any,
                });
                if (!putRes.ok) {
                    throw new Error(`Attachment upload HTTP ${putRes.status}`);
                }
                const attachBody = {
                    content: caption,
                    tts: false,
                    allowed_mentions: { parse: ["users"], replied_user: Boolean(opts.replyMessageId) },
                    attachments: [{ id: "0", filename: opts.filename, uploaded_filename: slot.upload_filename }],
                };
                if (opts.replyMessageId) {
                    try {
                        const res = await RestAPI.post({
                            url: `/channels/${channelId}/messages`,
                            body: {
                                ...attachBody,
                                nonce: `${Date.now()}`,
                                message_reference: {
                                    type: 0,
                                    channel_id: channelId,
                                    message_id: opts.replyMessageId,
                                    fail_if_not_exists: false,
                                },
                            },
                        });
                        return assertRestSuccess(res);
                    } catch {
                        // Fall through to plain attachment message if reply ref disallowed
                    }
                }
                const plainRes = await RestAPI.post({
                    url: `/channels/${channelId}/messages`,
                    body: {
                        ...attachBody,
                        nonce: `${Date.now()}`,
                        allowed_mentions: { parse: ["users"] },
                    },
                });
                return assertRestSuccess(plainRes);
            }
        } catch (e) {
            lastErr = e;
            logger.warn("Presigned attachment upload failed, trying FormData fallback:", e);
        }
    }

    // 2. FormData fallback (when base64 or Blob is present)
    if (opts.base64 && typeof FormData !== "undefined") {
        try {
            const formData = new FormData();
            formData.append(
                "payload_json",
                JSON.stringify({
                    content: caption,
                    attachments: [{ id: 0, filename: opts.filename }],
                })
            );
            formData.append("files[0]", {
                uri: `data:${opts.mimeType};base64,${opts.base64}`,
                name: opts.filename,
                type: opts.mimeType,
            } as any);

            const res = await RestAPI.post({
                url: `/channels/${channelId}/messages`,
                body: formData,
                headers: { "Content-Type": "multipart/form-data" },
            });
            return assertRestSuccess(res);
        } catch (e) {
            lastErr = e;
            logger.warn("FormData upload failed:", e);
        }
    }

    // 3. Direct URL fallback (Discord auto-embeds HTTPS image URLs)
    if (opts.sourceUrl) {
        return await sendChannelMessage(
            channelId,
            caption ? `${caption}\n${opts.sourceUrl}` : opts.sourceUrl,
            opts.replyMessageId
        );
    }

    throw lastErr || new Error("Failed to send generated image.");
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
