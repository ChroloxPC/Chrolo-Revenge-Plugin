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

export async function sendChannelMessage(
    channelId: string,
    content: string,
    replyMessageId?: string
): Promise<any> {
    const mu = getMessageUtil();
    const RestAPI = getRestAPI();
    const nonce = Date.now().toString();

    if (replyMessageId) {
        if (RestAPI?.post) {
            try {
                const res = await RestAPI.post({
                    url: `/channels/${channelId}/messages`,
                    body: {
                        content,
                        nonce,
                        tts: false,
                        message_reference: {
                            channel_id: channelId,
                            message_id: replyMessageId,
                            fail_if_not_exists: false,
                        },
                    },
                });
                return res?.body ?? res;
            } catch (e) {
                logger.warn("RestAPI reply send failed, trying messageUtil/plain fallback:", e);
            }
        }

        if (mu?.sendMessage) {
            try {
                return await mu.sendMessage(
                    channelId,
                    { content, tts: false, invalidEmojis: [], validNonShortcutEmojis: [] },
                    void 0,
                    {
                        nonce,
                        messageReference: {
                            channel_id: channelId,
                            message_id: replyMessageId,
                        },
                    }
                );
            } catch (e) {
                logger.warn("messageUtil reply send failed, trying plain send:", e);
            }
        }
    }

    if (mu?.sendMessage) {
        try {
            return await mu.sendMessage(channelId, { content }, void 0, { nonce });
        } catch (e) {
            logger.warn("messageUtil.sendMessage fallback to RestAPI:", e);
        }
    }

    if (!RestAPI?.post) {
        throw new Error("Discord RestAPI module unavailable.");
    }

    const res = await RestAPI.post({
        url: `/channels/${channelId}/messages`,
        body: { content, nonce, tts: false },
    });
    return res?.body ?? res;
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
