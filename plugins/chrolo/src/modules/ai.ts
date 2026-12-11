import { getStorage } from "../lib/storage";
import { getCurrentUserId, getRestAPI, sendChannelMessage, sendTyping } from "../lib/discord";

const IGNORED_TYPES = new Set([1, 2, 3, 4, 5, 6]); // RECIPIENT_ADD/REMOVE, CALL, CHANNEL_NAME/ICON_CHANGE, PINS_ADD

export async function generateAiReply(userId: string, prompt: string): Promise<string> {
    const s = getStorage();
    const cfg = s.ai;

    const history = cfg.history?.[userId] ?? [];
    const systemMsg = {
        role: "system",
        content: `Name: ${cfg.aiName}\nBackstory: ${cfg.backstory}\nPersonality: ${cfg.personality}\nRules: ${cfg.rules}`,
    };

    const messages = [systemMsg, ...history, { role: "user", content: prompt }];
    const headers: Record<string, string> = {
        Accept: "application/json",
        "Content-Type": "application/json",
    };
    if (cfg.apiKey?.trim()) {
        headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
    }

    const res = await fetch(cfg.endpoint || "https://opencode.ai/zen/v1/chat/completions", {
        method: "POST",
        headers,
        body: JSON.stringify({
            model: cfg.model || "deepseek-v4-flash-free",
            messages,
            temperature: 1.0,
            top_p: 1.0,
            max_tokens: 4096,
        }),
    });

    if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`AI HTTP ${res.status}: ${text.slice(0, 120)}`);
    }

    const data = await res.json();
    let reply = data?.choices?.[0]?.message?.content || "";
    reply = reply.replace(/<think>[\s\S]*?(?:<\/think>|$)\s*/gi, "").trim();

    if (!reply) return "what you mean?";

    const nextHistory = [...history, { role: "user" as const, content: prompt }, { role: "assistant" as const, content: reply }];
    cfg.history[userId] = nextHistory.slice(-10);
    return reply;
}

export async function generateNvidiaImage(prompt: string, channelId: string): Promise<void> {
    const apiKey = getStorage().ai.nvidiaApiKey?.trim();
    if (!apiKey) {
        throw new Error("Nvidia AI API key is not configured in Chrolo AI settings.");
    }

    const res = await fetch("https://ai.api.nvidia.com/v1/genai/stabilityai/stable-diffusion-3-medium", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: "application/json",
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            prompt,
            cfg_scale: 5,
            aspect_ratio: "16:9",
            seed: 0,
            steps: 40,
            negative_prompt: "blurry, low quality, distorted, bad anatomy",
        }),
    });

    if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(`Nvidia API ${res.status}: ${err.slice(0, 120)}`);
    }

    const body = await res.json();
    if (!body?.image) {
        throw new Error("No image returned from Nvidia API.");
    }

    const RestAPI = getRestAPI();
    if (!RestAPI?.post) {
        throw new Error("RestAPI unavailable for image upload.");
    }

    const formData = new FormData();
    formData.append(
        "payload_json",
        JSON.stringify({
            content: `Prompt: \`${prompt}\``,
            attachments: [{ id: 0, filename: "generated.png" }],
        })
    );
    formData.append("files[0]", {
        uri: `data:image/png;base64,${body.image}`,
        name: "generated.png",
        type: "image/png",
    } as any);

    await RestAPI.post({
        url: `/channels/${channelId}/messages`,
        body: formData,
        headers: { "Content-Type": "multipart/form-data" },
    });
}

export async function handleAiMessage(message: any, channel: any): Promise<void> {
    const selfId = getCurrentUserId();
    if (!selfId || !message?.author || message.author.bot || message.author.id === selfId) return;
    if (IGNORED_TYPES.has(message.type) || !message.content?.trim()) return;

    const cfg = getStorage().ai;
    const content: string = message.content;
    const authorId: string = message.author.id;
    const channelId: string = message.channel_id;
    const guildId: string | undefined = message.guild_id ?? channel?.guild_id;

    if (cfg.blockedUsers.includes(authorId)) return;
    if (cfg.bannedWords.some((w) => w && content.toLowerCase().includes(w.toLowerCase()))) return;

    const isMentioned =
        Array.isArray(message.mentions) && message.mentions.some((u: any) => u?.id === selfId);
    const isDm = !guildId && channel?.type === 1;
    const isGroupDm = !guildId && channel?.type === 3;

    let shouldReply = false;
    if (cfg.freeWillChannels.includes(channelId)) {
        shouldReply = true;
    } else if (cfg.global) {
        shouldReply = true;
    } else if (guildId && cfg.enabledServers.includes(guildId) && isMentioned) {
        shouldReply = true;
    } else if (cfg.enabledChannels.includes(channelId) && isMentioned) {
        shouldReply = true;
    } else if (isDm && cfg.dmUsers.includes(authorId)) {
        shouldReply = true;
    } else if (isGroupDm && cfg.enabledGroups.includes(channelId)) {
        shouldReply = true;
    } else if (isGroupDm && cfg.enabledGroupsMention.includes(channelId) && isMentioned) {
        shouldReply = true;
    }

    if (!shouldReply) return;

    await sendTyping(channelId);
    try {
        const reply = await generateAiReply(authorId, content);
        await sendChannelMessage(channelId, reply, cfg.disablePing ? undefined : message.id);
    } catch {
        // Ignore AI reply errors silently so chat doesn't break
    }
}
