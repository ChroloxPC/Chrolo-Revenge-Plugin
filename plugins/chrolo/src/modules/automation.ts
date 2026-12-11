import {
    addReaction,
    getChannelStore,
    getCurrentUserId,
    getGuildStore,
    sendChannelMessage,
} from "../lib/discord";
import { getStorage } from "../lib/storage";

const afkCooldowns = new Map<string, number>();
const mimicTimers = new Map<string, ReturnType<typeof setTimeout>>();
const autoMsgTimers = new Map<string, ReturnType<typeof setInterval>>();
const timedMsgTimeouts = new Map<string, ReturnType<typeof setTimeout>>();

export function addMimic(targetId: string): void {
    removeMimic(targetId);
    const timer = setTimeout(() => {
        mimicTimers.delete(targetId);
    }, 10 * 60 * 1000);
    mimicTimers.set(targetId, timer);
}

export function removeMimic(targetId: string): void {
    const existing = mimicTimers.get(targetId);
    if (existing) {
        clearTimeout(existing);
        mimicTimers.delete(targetId);
    }
}

export function clearAllMimics(): void {
    for (const timer of mimicTimers.values()) clearTimeout(timer);
    mimicTimers.clear();
}

export async function handleMimic(message: any): Promise<void> {
    const selfId = getCurrentUserId();
    if (!selfId || !message?.author || message.author.id === selfId) return;
    if (mimicTimers.has(message.author.id) && message.content?.trim()) {
        await sendChannelMessage(message.channel_id, message.content).catch(() => {});
    }
}

export async function handleAfk(message: any, channel: any): Promise<void> {
    const selfId = getCurrentUserId();
    if (!selfId || !message?.author || message.author.id === selfId || message.author.bot) return;

    const isMention = Array.isArray(message.mentions) && message.mentions.some((u: any) => u?.id === selfId);
    const isDm = !message.guild_id && channel?.type === 1;
    if (!isMention && !isDm) return;

    const s = getStorage();
    const afk = s.afk;

    if (afk.logsEnabled) {
        const guild = message.guild_id ? getGuildStore()?.getGuild?.(message.guild_id) : null;
        const entry = {
            id: Date.now().toString(),
            user: message.author.username || message.author.id,
            userId: message.author.id,
            channel: isDm ? "DM" : channel?.name || message.channel_id,
            guild: guild?.name || "Direct Message",
            content: message.content || "",
            time: new Date().toLocaleString(),
        };
        afk.logs = [entry, ...(afk.logs || [])].slice(0, 50);
    }

    if (afk.isOn) {
        const now = Date.now();
        const last = afkCooldowns.get(message.author.id) || 0;
        const cooldownMs = 5 * 60 * 1000;
        if (now - last >= cooldownMs || last < (afk.startTime || 0)) {
            afkCooldowns.set(message.author.id, now);
            await sendChannelMessage(
                message.channel_id,
                afk.reason || "I'm currently AFK.",
                message.id
            ).catch(() => {});
        }
    }
}

export async function handleAutoReactions(message: any): Promise<void> {
    const selfId = getCurrentUserId();
    if (!message?.author || (message.author.bot && message.author.id !== selfId)) return;
    if (!message.guild_id) return;

    const cfg = getStorage().reactions;
    const enabled =
        cfg.enabledChannels.includes(message.channel_id) ||
        cfg.enabledServers.includes(message.guild_id) ||
        cfg.global;

    if (!enabled) return;

    const userEmojis = cfg.userTriggers?.[message.author.id];
    if (Array.isArray(userEmojis)) {
        for (const emoji of userEmojis) {
            await addReaction(message.channel_id, message.id, emoji).catch(() => {});
        }
    }

    const lower = (message.content || "").toLowerCase();
    for (const [trigger, emojis] of Object.entries(cfg.textTriggers || {})) {
        if (trigger && lower.includes(trigger.toLowerCase()) && Array.isArray(emojis)) {
            for (const emoji of emojis) {
                await addReaction(message.channel_id, message.id, emoji).catch(() => {});
            }
        }
    }
}

export async function handleMirror(message: any): Promise<void> {
    const selfId = getCurrentUserId();
    if (!message?.author || message.author.id === selfId) return;

    const rule = getStorage().mirrors?.[message.channel_id];
    if (!rule) return;

    const authorName = message.author.global_name || message.author.username || "User";
    const text = message.content || "";
    const attachmentUrls = Array.isArray(message.attachments)
        ? message.attachments.map((a: any) => a.url).filter(Boolean)
        : [];
    const combined = [text, ...attachmentUrls].filter(Boolean).join("\n");
    if (!combined) return;

    if (rule.mode === "webhook" && rule.webhook) {
        const avatarUrl = message.author.avatar
            ? `https://cdn.discordapp.com/avatars/${message.author.id}/${message.author.avatar}.png`
            : undefined;
        await fetch(rule.webhook, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                content: combined,
                username: authorName,
                avatar_url: avatarUrl,
            }),
        }).catch(() => {});
    } else if (rule.targetId) {
        await sendChannelMessage(rule.targetId, `**${authorName}**: ${combined}`).catch(() => {});
    }
}

export async function handleWelcomer(event: any): Promise<void> {
    const guildId = event?.guildId;
    const user = event?.user;
    if (!guildId || !user?.id) return;

    const setup = getStorage().welcomer?.[guildId];
    if (!setup?.channelId || !setup?.textMessage) return;

    const guild = getGuildStore()?.getGuild?.(guildId);
    const channel = getChannelStore()?.getChannel?.(setup.channelId);
    if (!channel) return;

    const text = setup.textMessage
        .replace(/{user}/gi, `<@${user.id}>`)
        .replace(/{server}/gi, guild?.name || "Server")
        .replace(/{count}/gi, String(guild?.memberCount ?? ""));

    await sendChannelMessage(setup.channelId, text).catch(() => {});
}

function unitToMs(interval: number, unit: string): number {
    const base = Math.max(5, interval || 60);
    switch (unit) {
        case "second":
            return Math.max(5000, base * 1000);
        case "minute":
            return base * 60 * 1000;
        case "hour":
            return base * 60 * 60 * 1000;
        case "day":
            return base * 24 * 60 * 60 * 1000;
        default:
            return base * 60 * 1000;
    }
}

export function syncSchedulers(): void {
    stopSchedulers();
    const s = getStorage();

    for (const rule of s.autoMsg) {
        if (!rule.channelId || !rule.message) continue;
        const ms = unitToMs(rule.interval, rule.unit);
        const timer = setInterval(() => {
            sendChannelMessage(rule.channelId, rule.message).catch(() => {});
        }, ms);
        autoMsgTimers.set(rule.id, timer);
    }

    const now = Date.now();
    for (const item of s.timedMsg) {
        if (!item.channelId || !item.message || !item.triggerAt) continue;
        const wait = item.triggerAt - now;
        if (wait <= 0) continue;
        const timeout = setTimeout(async () => {
            await sendChannelMessage(item.channelId, item.message).catch(() => {});
            const store = getStorage();
            store.timedMsg = store.timedMsg.filter((t) => t.id !== item.id);
            timedMsgTimeouts.delete(item.id);
        }, wait);
        timedMsgTimeouts.set(item.id, timeout);
    }
}

export function stopSchedulers(): void {
    for (const t of autoMsgTimers.values()) clearInterval(t);
    autoMsgTimers.clear();
    for (const t of timedMsgTimeouts.values()) clearTimeout(t);
    timedMsgTimeouts.clear();
}
