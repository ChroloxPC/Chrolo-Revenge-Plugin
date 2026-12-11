(function(exports,_vendetta,common,metro,toasts,plugin,commands,storage,components){'use strict';let _UserStore;
let _ChannelStore;
let _GuildStore;
let _GuildChannelStore;
let _GuildRoleStore;
let _EmojiStore;
let _RestAPI;
let _messageUtil;
function getUserStore() {
    return (_UserStore ?? (_UserStore = metro.findByStoreName("UserStore")));
}
function getChannelStore() {
    return (_ChannelStore ?? (_ChannelStore = metro.findByStoreName("ChannelStore")));
}
function getGuildStore() {
    return (_GuildStore ?? (_GuildStore = metro.findByStoreName("GuildStore")));
}
function getGuildChannelStore() {
    return (_GuildChannelStore ?? (_GuildChannelStore = metro.findByStoreName("GuildChannelStore")));
}
function getGuildRoleStore() {
    return (_GuildRoleStore ?? (_GuildRoleStore = metro.findByStoreName("GuildRoleStore")));
}
function getEmojiStore() {
    return (_EmojiStore ?? (_EmojiStore = metro.findByStoreName("EmojiStore")));
}
function getRestAPI() {
    return (_RestAPI ?? (_RestAPI = metro.findByProps("getAPIBaseURL") || metro.findByProps("get", "post", "del")));
}
function getMessageUtil() {
    return (_messageUtil ?? (_messageUtil = metro.findByProps("sendBotMessage")));
}
function getCurrentUser() {
    return getUserStore()?.getCurrentUser?.() ?? null;
}
function getCurrentUserId() {
    return getCurrentUser()?.id;
}
async function sendChannelMessage(channelId, content, replyMessageId) {
    const mu = getMessageUtil();
    const RestAPI = getRestAPI();
    const payload = { content };
    if (replyMessageId) {
        payload.message_reference = {
            channel_id: channelId,
            message_id: replyMessageId,
        };
    }
    if (mu?.sendMessage && !replyMessageId) {
        try {
            const nonce = Date.now().toString();
            return await mu.sendMessage(channelId, payload, void 0, { nonce });
        }
        catch (e) {
            _vendetta.logger.warn("messageUtil.sendMessage fallback to RestAPI:", e);
        }
    }
    if (!RestAPI?.post) {
        throw new Error("Discord RestAPI module unavailable.");
    }
    const res = await RestAPI.post({
        url: `/channels/${channelId}/messages`,
        body: payload,
    });
    return res?.body ?? res;
}
function sendEphemeral(channelId, content) {
    const mu = getMessageUtil();
    if (mu?.sendBotMessage) {
        mu.sendBotMessage(channelId, content);
        return;
    }
    toasts.showToast(content.slice(0, 120));
}
async function deleteMessage(channelId, messageId) {
    const RestAPI = getRestAPI();
    if (!RestAPI?.del)
        return;
    await RestAPI.del({
        url: `/channels/${channelId}/messages/${messageId}`,
    });
}
async function addReaction(channelId, messageId, rawEmoji) {
    const RestAPI = getRestAPI();
    if (!RestAPI?.put)
        return;
    let formatted = rawEmoji.trim();
    const customMatch = formatted.match(/^<a?:(\w+):(\d+)>$/);
    if (customMatch) {
        formatted = `${customMatch[1]}:${customMatch[2]}`;
    }
    else {
        formatted = encodeURIComponent(formatted);
    }
    await RestAPI.put({
        url: `/channels/${channelId}/messages/${messageId}/reactions/${formatted}/@me`,
    });
}
async function sendDirectMessage(userId, content) {
    const RestAPI = getRestAPI();
    if (!RestAPI?.post)
        throw new Error("RestAPI unavailable");
    const dmRes = await RestAPI.post({
        url: "/users/@me/channels",
        body: { recipient_id: userId },
    });
    const dmChannelId = dmRes?.body?.id ?? dmRes?.id;
    if (!dmChannelId)
        throw new Error("Could not open DM channel");
    await sendChannelMessage(dmChannelId, content);
}
async function sendTyping(channelId) {
    const RestAPI = getRestAPI();
    if (!RestAPI?.post)
        return;
    await RestAPI.post({ url: `/channels/${channelId}/typing` }).catch(() => { });
}
function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}const DEFAULT_AI = {
    global: false,
    enabledServers: [],
    enabledChannels: [],
    dmUsers: [],
    enabledGroups: [],
    enabledGroupsMention: [],
    freeWillChannels: [],
    aiName: "Chrolo",
    backstory: "You are Chrolo, a helpful and witty AI assistant.",
    personality: "Friendly, helpful, and sometimes sarcastic.",
    rules: "Keep responses concise. Do not ping @everyone.",
    bannedWords: ["age", "year old", "y/o", "birth"],
    disablePing: false,
    blockedUsers: [],
    endpoint: "https://opencode.ai/zen/v1/chat/completions",
    model: "deepseek-v4-flash-free",
    apiKey: "",
    nvidiaApiKey: "",
    history: {},
};
function initStorage() {
    if (plugin.storage.masterEnabled === undefined)
        plugin.storage.masterEnabled = true;
    if (plugin.storage.prefix === undefined)
        plugin.storage.prefix = "!";
    if (plugin.storage.allowSelfOnly === undefined)
        plugin.storage.allowSelfOnly = true;
    if (!Array.isArray(plugin.storage.allowedUsers))
        plugin.storage.allowedUsers = [];
    plugin.storage.utilities = {
        calculator: true,
        currency: true,
        ip: true,
        igFix: true,
        ytFix: true,
        chatPrefixCommands: false,
        ...(plugin.storage.utilities || {}),
    };
    plugin.storage.afk = {
        isOn: false,
        reason: "I'm currently AFK.",
        logsEnabled: false,
        startTime: 0,
        logs: [],
        ...(plugin.storage.afk || {}),
    };
    plugin.storage.ai = {
        ...DEFAULT_AI,
        ...(plugin.storage.ai || {}),
    };
    plugin.storage.rpc = {
        enabled: false,
        type: 0,
        name: "Chrolo",
        applicationId: "",
        details: "",
        state: "",
        largeImage: "",
        largeText: "",
        smallImage: "",
        smallText: "",
        button1Text: "",
        button1Url: "",
        button2Text: "",
        button2Url: "",
        enableProgressBar: false,
        startTimestamp: 0,
        endTimestamp: 0,
        gameSpoofing: false,
        selectedGame: "none",
        ...(plugin.storage.rpc || {}),
    };
    plugin.storage.reactions = {
        global: false,
        enabledServers: [],
        enabledChannels: [],
        textTriggers: {},
        userTriggers: {},
        ...(plugin.storage.reactions || {}),
    };
    plugin.storage.clipboard = {
        triggers: {},
        ...(plugin.storage.clipboard || {}),
    };
    if (!Array.isArray(plugin.storage.autoMsg))
        plugin.storage.autoMsg = [];
    if (!Array.isArray(plugin.storage.timedMsg))
        plugin.storage.timedMsg = [];
    if (!plugin.storage.mirrors || typeof plugin.storage.mirrors !== "object")
        plugin.storage.mirrors = {};
    if (!plugin.storage.welcomer || typeof plugin.storage.welcomer !== "object")
        plugin.storage.welcomer = {};
    if (!plugin.storage.qr || typeof plugin.storage.qr !== "object")
        plugin.storage.qr = {};
    return plugin.storage;
}
function getStorage() {
    return plugin.storage;
}
function isUserAllowed(userId, selfId) {
    const s = getStorage();
    if (selfId && userId === selfId)
        return true;
    if (s.allowSelfOnly)
        return false;
    return s.allowedUsers.includes(userId);
}// Safe recursive-descent math parser (no eval / new Function)
function evaluateMath(expr) {
    const normalized = expr
        .trim()
        .replace(/×/g, "*")
        .replace(/÷/g, "/")
        .replace(/\s+/g, "");
    if (!/^[0-9+\-*/().^%]+$/.test(normalized) || !/[+\-*/^%]/.test(normalized)) {
        return null;
    }
    let pos = 0;
    function parseExpression() {
        let value = parseTerm();
        while (pos < normalized.length && (normalized[pos] === "+" || normalized[pos] === "-")) {
            const op = normalized[pos++];
            const right = parseTerm();
            value = op === "+" ? value + right : value - right;
        }
        return value;
    }
    function parseTerm() {
        let value = parsePower();
        while (pos < normalized.length &&
            (normalized[pos] === "*" || normalized[pos] === "/" || normalized[pos] === "%")) {
            const op = normalized[pos++];
            const right = parsePower();
            if (op === "*")
                value *= right;
            else if (op === "/")
                value /= right;
            else
                value %= right;
        }
        return value;
    }
    function parsePower() {
        const base = parseUnary();
        if (pos < normalized.length && normalized[pos] === "^") {
            pos++;
            const exp = parsePower();
            return Math.pow(base, exp);
        }
        return base;
    }
    function parseUnary() {
        if (normalized[pos] === "+") {
            pos++;
            return parseUnary();
        }
        if (normalized[pos] === "-") {
            pos++;
            return -parseUnary();
        }
        return parsePrimary();
    }
    function parsePrimary() {
        if (normalized[pos] === "(") {
            pos++;
            const value = parseExpression();
            if (normalized[pos] !== ")")
                throw new Error("Unmatched parenthesis");
            pos++;
            return value;
        }
        const start = pos;
        let sawDot = false;
        while (pos < normalized.length &&
            ((normalized[pos] >= "0" && normalized[pos] <= "9") || (normalized[pos] === "." && !sawDot))) {
            if (normalized[pos] === ".")
                sawDot = true;
            pos++;
        }
        if (pos === start)
            throw new Error("Unexpected token");
        return parseFloat(normalized.slice(start, pos));
    }
    try {
        const result = parseExpression();
        if (pos !== normalized.length || !Number.isFinite(result) || Number.isNaN(result)) {
            return null;
        }
        if (result.toString() === expr.trim())
            return null;
        return result;
    }
    catch {
        return null;
    }
}
let cachedUsdRates = null;
let lastRatesFetch = 0;
async function getUsdRates() {
    const now = Date.now();
    if (cachedUsdRates && now - lastRatesFetch < 3600000) {
        return cachedUsdRates;
    }
    try {
        const res = await fetch("https://open.er-api.com/v6/latest/USD");
        const data = await res.json();
        if (data?.result === "success" && data?.rates) {
            cachedUsdRates = data.rates;
            lastRatesFetch = now;
            return cachedUsdRates;
        }
    }
    catch {
        // ignore network errors
    }
    return cachedUsdRates;
}
async function getBinancePrice(symbol) {
    try {
        const res = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`);
        const data = await res.json();
        if (data?.price)
            return parseFloat(data.price);
    }
    catch {
        // ignore
    }
    return null;
}
async function getValueInUsd(code) {
    if (code === "USD" || code === "USDT")
        return 1;
    const rates = await getUsdRates();
    if (rates && rates[code])
        return 1 / rates[code];
    return await getBinancePrice(`${code}USDT`);
}
async function convertCurrency(amount, fromCode, toCode) {
    const from = fromCode.toUpperCase();
    const to = toCode.toUpperCase();
    if (from === to)
        return null;
    const [fromVal, toVal] = await Promise.all([getValueInUsd(from), getValueInUsd(to)]);
    if (fromVal === null || toVal === null || toVal === 0)
        return null;
    const converted = (amount * fromVal) / toVal;
    const formatted = converted < 0.01 ? converted.toPrecision(4) : converted.toLocaleString("en-US", { maximumFractionDigits: 4 });
    return `${amount} ${from} = **${formatted} ${to}**`;
}
async function lookupIp(query) {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(query.trim())}`);
    const data = await res.json();
    if (!data?.success) {
        return `\`\`\`\nIP Lookup Failed: ${data?.message || "Invalid IP/domain"}\n\`\`\``;
    }
    const lines = [
        "```ini",
        "[ IP LOOKUP RESULTS ]",
        "",
        `Target      : ${data.ip}`,
        `ISP         : ${data.connection?.isp || "N/A"}`,
        `Organization: ${data.connection?.org || "N/A"}`,
        `ASN         : ${data.connection?.asn || "N/A"}`,
        "----------------------------------------",
        `Country     : ${data.country} (${data.country_code})`,
        `Region      : ${data.region} (${data.region_code})`,
        `City        : ${data.city}`,
        `Postal Code : ${data.postal || "N/A"}`,
        `Timezone    : ${data.timezone?.id || "N/A"}`,
        `Coordinates : ${data.latitude}, ${data.longitude}`,
        "```",
        `[View on Google Maps](https://www.google.com/maps/search/?api=1&query=${data.latitude},${data.longitude})`,
    ];
    return lines.join("\n");
}
function extractInstagramFix(content) {
    if (!content.includes("instagram.com"))
        return null;
    if (content.includes("kkinstagram.com") || content.includes("ddinstagram.com"))
        return null;
    const patterns = [
        /instagram\.com\/reels?\/([A-Za-z0-9_-]+)/,
        /instagram\.com\/reel\/([A-Za-z0-9_-]+)/,
        /instagram\.com\/p\/([A-Za-z0-9_-]+)/,
    ];
    for (const p of patterns) {
        const match = content.match(p);
        if (match?.[1]) {
            const id = match[1].split("?")[0].split("/")[0];
            return `[+](https://kkinstagram.com/reels/${id})`;
        }
    }
    return null;
}
function extractYouTubeFix(content) {
    if (!content.includes("youtube.com") && !content.includes("youtu.be"))
        return null;
    if (content.includes("koutube.com"))
        return null;
    const patterns = [
        /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/i,
        /youtube\.com\/shorts\/([^"&?/\s]{11})/i,
    ];
    for (const p of patterns) {
        const match = content.match(p);
        if (match?.[1]) {
            return `[+](https://koutube.com/${match[1]})`;
        }
    }
    return null;
}
const NEKOBOT_ENDPOINT_MAP = {
    anal: "hanal",
    boobs: "hboobs",
};
const WAIFU_ACTIONS = [
    { name: "waifu", type: "mixed" },
    { name: "neko", type: "mixed" },
    { name: "hug", type: "sfw" },
    { name: "kiss", type: "sfw" },
    { name: "pat", type: "sfw" },
    { name: "slap", type: "sfw" },
    { name: "blowjob", type: "nsfw", source: "waifu" },
    { name: "hentai", type: "nsfw", source: "neko" },
    { name: "anal", type: "nsfw", source: "neko" },
    { name: "boobs", type: "nsfw", source: "neko" },
];
async function fetchWaifuMedia(action, isNsfwChannel) {
    const cfg = WAIFU_ACTIONS.find((a) => a.name === action.toLowerCase());
    if (!cfg)
        return null;
    if (cfg.type === "nsfw") {
        if (!isNsfwChannel)
            return null;
        const endpoint = "source" in cfg && cfg.source === "waifu" ? "pgif" : NEKOBOT_ENDPOINT_MAP[cfg.name] || cfg.name;
        const res = await fetch(`https://nekobot.xyz/api/image?type=${encodeURIComponent(endpoint)}`);
        const data = await res.json();
        return data?.message || null;
    }
    if (cfg.type === "mixed" && isNsfwChannel) {
        const endpoint = cfg.name === "waifu" ? "hentai" : "neko";
        const res = await fetch(`https://nekobot.xyz/api/image?type=${endpoint}`);
        const data = await res.json();
        return data?.message || null;
    }
    const res = await fetch(`https://nekos.life/api/v2/img/${encodeURIComponent(cfg.name)}`);
    const data = await res.json();
    return data?.url || null;
}
async function handleChatUtilities(message, channelId, prefix) {
    const content = (message.content || "").trim();
    if (!content || content.startsWith(prefix))
        return false;
    const s = getStorage();
    const u = s.utilities;
    if (u.igFix) {
        const ig = extractInstagramFix(content);
        if (ig) {
            await sendChannelMessage(channelId, ig);
            return true;
        }
    }
    if (u.ytFix) {
        const yt = extractYouTubeFix(content);
        if (yt) {
            await sendChannelMessage(channelId, yt);
            return true;
        }
    }
    if (u.calculator) {
        const mathRes = evaluateMath(content);
        if (mathRes !== null) {
            await sendChannelMessage(channelId, mathRes.toString());
            return true;
        }
    }
    if (u.currency) {
        const match = content.match(/^(\d+(?:\.\d+)?)?\s*([a-zA-Z]{3,5})\s+(?:to|in)\s+([a-zA-Z]{3,5})$/i);
        if (match) {
            const amount = match[1] ? parseFloat(match[1]) : 1;
            const res = await convertCurrency(amount, match[2], match[3]);
            if (res) {
                await sendChannelMessage(channelId, res);
                return true;
            }
        }
    }
    if (u.ip) {
        const ipMatch = content.match(/^ip\s+(.+)$/i);
        if (ipMatch?.[1]) {
            const out = await lookupIp(ipMatch[1]);
            await sendChannelMessage(channelId, out);
            return true;
        }
    }
    return false;
}const IGNORED_TYPES = new Set([1, 2, 3, 4, 5, 6]); // RECIPIENT_ADD/REMOVE, CALL, CHANNEL_NAME/ICON_CHANGE, PINS_ADD
async function generateAiReply(userId, prompt) {
    const s = getStorage();
    const cfg = s.ai;
    const history = cfg.history?.[userId] ?? [];
    const systemMsg = {
        role: "system",
        content: `Name: ${cfg.aiName}\nBackstory: ${cfg.backstory}\nPersonality: ${cfg.personality}\nRules: ${cfg.rules}`,
    };
    const messages = [systemMsg, ...history, { role: "user", content: prompt }];
    const headers = {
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
    if (!reply)
        return "what you mean?";
    const nextHistory = [...history, { role: "user", content: prompt }, { role: "assistant", content: reply }];
    cfg.history[userId] = nextHistory.slice(-10);
    return reply;
}
async function generateNvidiaImage(prompt, channelId) {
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
    formData.append("payload_json", JSON.stringify({
        content: `Prompt: \`${prompt}\``,
        attachments: [{ id: 0, filename: "generated.png" }],
    }));
    formData.append("files[0]", {
        uri: `data:image/png;base64,${body.image}`,
        name: "generated.png",
        type: "image/png",
    });
    await RestAPI.post({
        url: `/channels/${channelId}/messages`,
        body: formData,
        headers: { "Content-Type": "multipart/form-data" },
    });
}
async function handleAiMessage(message, channel) {
    const selfId = getCurrentUserId();
    if (!selfId || !message?.author || message.author.bot || message.author.id === selfId)
        return;
    if (IGNORED_TYPES.has(message.type) || !message.content?.trim())
        return;
    const cfg = getStorage().ai;
    const content = message.content;
    const authorId = message.author.id;
    const channelId = message.channel_id;
    const guildId = message.guild_id ?? channel?.guild_id;
    if (cfg.blockedUsers.includes(authorId))
        return;
    if (cfg.bannedWords.some((w) => w && content.toLowerCase().includes(w.toLowerCase())))
        return;
    const isMentioned = Array.isArray(message.mentions) && message.mentions.some((u) => u?.id === selfId);
    const isDm = !guildId && channel?.type === 1;
    const isGroupDm = !guildId && channel?.type === 3;
    let shouldReply = false;
    if (cfg.freeWillChannels.includes(channelId)) {
        shouldReply = true;
    }
    else if (cfg.global) {
        shouldReply = true;
    }
    else if (guildId && cfg.enabledServers.includes(guildId) && isMentioned) {
        shouldReply = true;
    }
    else if (cfg.enabledChannels.includes(channelId) && isMentioned) {
        shouldReply = true;
    }
    else if (isDm && cfg.dmUsers.includes(authorId)) {
        shouldReply = true;
    }
    else if (isGroupDm && cfg.enabledGroups.includes(channelId)) {
        shouldReply = true;
    }
    else if (isGroupDm && cfg.enabledGroupsMention.includes(channelId) && isMentioned) {
        shouldReply = true;
    }
    if (!shouldReply)
        return;
    await sendTyping(channelId);
    try {
        const reply = await generateAiReply(authorId, content);
        await sendChannelMessage(channelId, reply, cfg.disablePing ? undefined : message.id);
    }
    catch {
        // Ignore AI reply errors silently so chat doesn't break
    }
}const RPC_SOCKET_ID = "ChroloRPC";
const SPOOF_GAMES = {
    minecraft: {
        appId: "1402418491272986635",
        name: "Minecraft",
        img: "https://cdn.discordapp.com/app-icons/1402418491272986635/166fbad351ecdd02d11a3b464748f66b.png?size=240&keep_aspect_ratio=false",
    },
    genshin: {
        appId: "762434991303950386",
        name: "Genshin Impact",
        img: "https://cdn.discordapp.com/app-icons/762434991303950386/eb0e25b739e4fa38c1671a3d1edcd1e0.png?size=240&keep_aspect_ratio=false",
    },
    wuthering_waves: {
        appId: "1247227126416146462",
        name: "Wuthering Waves",
        img: "https://cdn.discordapp.com/app-icons/1247227126416146462/c7bb04bdddaa82cf045b02df7168365e.png?size=240&keep_aspect_ratio=false",
    },
    forza_horizon_5: {
        appId: "905961880789590076",
        name: "Forza Horizon 5",
        img: "https://cdn.discordapp.com/app-icons/905961880789590076/229e83c3817d45ecabdaa2f343eadd34.png?size=240&keep_aspect_ratio=false",
    },
    arknights_endfield: {
        appId: "1461154307171811401",
        name: "Arknights:Endfield",
        img: "https://cdn.discordapp.com/app-icons/1461154307171811401/a1c43f46f274856e6fb9edc8afda149d.png?size=240&keep_aspect_ratio=false",
    },
    valorant: {
        appId: "700136079562375258",
        name: "Valorant",
        img: "https://cdn.discordapp.com/app-icons/700136079562375258/e55fc8259df1548328f977d302779ab7.png?size=240&keep_aspect_ratio=false",
    },
    gta5: {
        appId: "1402418714716143646",
        name: "GTA5",
        img: "https://cdn.discordapp.com/app-icons/1402418714716143646/b77111108195cd5e4dd2011dd39bf67d.png?size=240&keep_aspect_ratio=false",
    },
    vrchat: {
        appId: "398632010442211348",
        name: "VRChat",
        img: "https://cdn.discordapp.com/app-icons/398632010442211348/5881acfa9405ee69158591ec1a791c74.png?size=240&keep_aspect_ratio=false",
    },
    cs2: {
        appId: "1158877933042143272",
        name: "Counter-Strike 2",
        img: "https://cdn.discordapp.com/app-icons/1158877933042143272/558f5a26ecb3b17c3dea3d15c1df537a.png?size=80&keep_aspect_ratio=false",
    },
};
let rpcTimer = null;
let gameStartEpoch = Date.now();
function buildActivityPayload() {
    const { rpc } = getStorage();
    if (!rpc.enabled)
        return null;
    if (rpc.gameSpoofing && rpc.selectedGame && SPOOF_GAMES[rpc.selectedGame]) {
        const game = SPOOF_GAMES[rpc.selectedGame];
        return {
            application_id: game.appId,
            name: game.name,
            type: 0,
            timestamps: { start: gameStartEpoch },
            assets: {
                large_image: game.img,
                large_text: game.name,
            },
        };
    }
    const activity = {
        application_id: rpc.applicationId || getCurrentUserId() || "0",
        name: rpc.name || "Chrolo",
        type: typeof rpc.type === "number" ? rpc.type : 0,
    };
    if (activity.type === 1) {
        activity.url = "https://twitch.tv/discord";
    }
    if (rpc.details)
        activity.details = rpc.details;
    if (rpc.state)
        activity.state = rpc.state;
    if (rpc.enableProgressBar && rpc.endTimestamp > 0) {
        activity.timestamps = {
            start: rpc.startTimestamp || Date.now(),
            end: rpc.endTimestamp,
        };
    }
    else if (rpc.startTimestamp > 0) {
        activity.timestamps = { start: rpc.startTimestamp };
    }
    const assets = {};
    if (rpc.largeImage) {
        assets.large_image = rpc.largeImage;
        if (rpc.largeText)
            assets.large_text = rpc.largeText;
    }
    if (rpc.smallImage) {
        assets.small_image = rpc.smallImage;
        if (rpc.smallText)
            assets.small_text = rpc.smallText;
    }
    if (Object.keys(assets).length > 0)
        activity.assets = assets;
    const isValidUrl = (u) => u && (u.startsWith("http://") || u.startsWith("https://"));
    const buttons = [];
    const buttonUrls = [];
    if (rpc.button1Text && isValidUrl(rpc.button1Url)) {
        buttons.push(rpc.button1Text);
        buttonUrls.push(rpc.button1Url);
    }
    if (rpc.button2Text && isValidUrl(rpc.button2Url)) {
        buttons.push(rpc.button2Text);
        buttonUrls.push(rpc.button2Url);
    }
    if (buttons.length > 0) {
        activity.buttons = buttons;
        activity.metadata = { button_urls: buttonUrls };
    }
    return activity;
}
function applyRpc() {
    const activity = buildActivityPayload();
    common.FluxDispatcher.dispatch({
        type: "LOCAL_ACTIVITY_UPDATE",
        activity,
        socketId: RPC_SOCKET_ID,
    });
}
function clearRpc() {
    common.FluxDispatcher.dispatch({
        type: "LOCAL_ACTIVITY_UPDATE",
        activity: null,
        socketId: RPC_SOCKET_ID,
    });
}
function startRpcLoop() {
    stopRpcLoop();
    gameStartEpoch = Date.now();
    const { rpc } = getStorage();
    if (!rpc.enabled) {
        clearRpc();
        return;
    }
    applyRpc();
    rpcTimer = setInterval(() => {
        if (getStorage().rpc.enabled) {
            applyRpc();
        }
    }, 60000);
}
function stopRpcLoop() {
    if (rpcTimer) {
        clearInterval(rpcTimer);
        rpcTimer = null;
    }
}class QuestRunner {
    constructor() {
        this.running = false;
        this.stopped = false;
        this.logs = [];
        this.listeners = new Set();
        this.abortHandles = new Set();
    }
    subscribe(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    }
    emit() {
        for (const fn of this.listeners)
            fn();
    }
    log(msg) {
        const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
        this.logs = [line, ...this.logs].slice(0, 80);
        this.emit();
    }
    sleep(ms) {
        return new Promise((resolve, reject) => {
            if (this.stopped)
                return reject(new Error("Stopped"));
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
    async fetchQuests() {
        const RestAPI = getRestAPI();
        if (!RestAPI?.get)
            throw new Error("RestAPI unavailable");
        const res = await RestAPI.get({ url: "/quests/@me" });
        const body = res?.body ?? res;
        return Array.isArray(body?.quests) ? body.quests : [];
    }
    filterValid(quests) {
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
        for (const cancel of this.abortHandles)
            cancel();
        this.abortHandles.clear();
        this.log("Stopped quest runner.");
    }
    async runAllValid() {
        if (this.running)
            return "Quest runner is already active.";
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
                if (this.stopped)
                    break;
                await this.processQuest(q);
            }
            this.running = false;
            return "Quest run finished.";
        }
        catch (err) {
            this.log(`Fatal error: ${err?.message || err}`);
            this.running = false;
            return `Quest run failed: ${err?.message || err}`;
        }
    }
    async processQuest(quest) {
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
            }
            catch (e) {
                this.log(`[${name}] Enroll failed: ${e?.message || e}`);
                return;
            }
        }
        const tasks = (quest.config.task_config || quest.config.task_config_v2)?.tasks || {};
        const playKey = Object.keys(tasks).find((k) => k === "PLAY_ON_DESKTOP");
        const videoKey = Object.keys(tasks).find((k) => ["WATCH_VIDEO", "WATCH_VIDEO_ON_MOBILE"].includes(k));
        if (videoKey) {
            await this.runVideo(quest, name, tasks[videoKey].target, videoKey);
        }
        else if (playKey) {
            await this.runPlay(quest, name, tasks[playKey].target, playKey);
        }
        else {
            this.log(`[${name}] Unsupported quest task type.`);
        }
    }
    async runVideo(quest, name, target, taskKey) {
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
            }
            catch (e) {
                if (e?.message === "Stopped")
                    return;
                this.log(`[${name}] Video error: ${e?.message || e}`);
                await this.sleep(5000).catch(() => { });
            }
        }
        if (current >= target && !this.stopped) {
            await RestAPI.post({
                url: `/quests/${quest.id}/video-progress`,
                body: { timestamp: target },
            }).catch(() => { });
            this.log(`[${name}] Completed target timestamp.`);
        }
    }
    async runPlay(quest, name, target, taskKey) {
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
            }
            catch (e) {
                if (e?.message === "Stopped")
                    return;
                this.log(`[${name}] Heartbeat error: ${e?.message || e}`);
                await this.sleep(5000).catch(() => { });
            }
        }
    }
}
const questRunner = new QuestRunner();async function fetchAsDataUri(url) {
    try {
        const res = await fetch(url);
        const blob = await res.blob();
        return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    }
    catch {
        return null;
    }
}
function getGuildChannelsList(guildId) {
    const gcs = getGuildChannelStore();
    const cs = getChannelStore();
    if (cs?.getMutableGuildChannelsForGuild) {
        const map = cs.getMutableGuildChannelsForGuild(guildId);
        if (map && typeof map === "object") {
            return Object.values(map);
        }
    }
    const raw = gcs?.getChannels?.(guildId);
    if (!raw || typeof raw !== "object")
        return [];
    const seen = new Map();
    for (const key of Object.keys(raw)) {
        const list = raw[key];
        if (!Array.isArray(list))
            continue;
        for (const item of list) {
            const ch = item?.channel ?? item;
            if (ch?.id && ch.guild_id === guildId) {
                seen.set(ch.id, ch);
            }
        }
    }
    return Array.from(seen.values());
}
function getGuildRolesList(guildId) {
    const grs = getGuildRoleStore();
    const gs = getGuildStore();
    const sorted = grs?.getSortedRoles?.(guildId);
    if (Array.isArray(sorted))
        return sorted;
    const map = grs?.getRoles?.(guildId) ?? gs?.getGuild?.(guildId)?.roles;
    if (map && typeof map === "object") {
        return Object.values(map);
    }
    return [];
}
class ServerClonerRunner {
    constructor() {
        this.running = false;
        this.stopped = false;
        this.logs = [];
        this.listeners = new Set();
    }
    subscribe(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    }
    emit() {
        for (const fn of this.listeners)
            fn();
    }
    log(msg) {
        const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
        this.logs = [line, ...this.logs].slice(0, 100);
        this.emit();
    }
    stop() {
        this.stopped = true;
        this.log("Stop signal received. Halting cloner...");
    }
    async cloneServer(sourceGuildId, targetGuildId, options = {}) {
        if (this.running)
            return "Server cloner is already running.";
        const GuildStore = getGuildStore();
        const RestAPI = getRestAPI();
        const sourceGuild = GuildStore?.getGuild?.(sourceGuildId);
        const targetGuild = GuildStore?.getGuild?.(targetGuildId);
        if (!sourceGuild)
            throw new Error("Source server not found in cache.");
        if (!targetGuild)
            throw new Error("Target server not found in cache.");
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
        const roleMapping = new Map();
        let created = 0;
        let failed = 0;
        try {
            this.log(`Cloning: ${sourceGuild.name} -> ${targetGuild.name}`);
            // 1. Cleanup target server
            if (opts.deleteChannels) {
                const targetChannels = getGuildChannelsList(targetGuildId);
                for (const ch of targetChannels) {
                    if (this.stopped)
                        break;
                    try {
                        await RestAPI.del({ url: `/channels/${ch.id}` });
                        this.log(`Deleted channel: ${ch.name}`);
                        await delay(2500);
                    }
                    catch (e) {
                        failed++;
                        this.log(`Failed delete channel ${ch.name}: ${e?.message || e}`);
                    }
                }
            }
            if (opts.deleteRoles && !this.stopped) {
                const targetRoles = getGuildRolesList(targetGuildId).filter((r) => r.name !== "@everyone" && !r.managed && r.id !== targetGuildId);
                for (const role of targetRoles) {
                    if (this.stopped)
                        break;
                    try {
                        await RestAPI.del({ url: `/guilds/${targetGuildId}/roles/${role.id}` });
                        this.log(`Deleted role: ${role.name}`);
                        await delay(2500);
                    }
                    catch (e) {
                        failed++;
                        this.log(`Failed delete role ${role.name}: ${e?.message || e}`);
                    }
                }
            }
            if (opts.deleteEmojis && !this.stopped) {
                const targetEmojis = getEmojiStore()?.getGuildEmoji?.(targetGuildId) || [];
                for (const emoji of targetEmojis) {
                    if (this.stopped)
                        break;
                    try {
                        await RestAPI.del({ url: `/guilds/${targetGuildId}/emojis/${emoji.id}` });
                        this.log(`Deleted emoji: ${emoji.name}`);
                        await delay(2500);
                    }
                    catch {
                        failed++;
                    }
                }
            }
            // 2. Clone roles
            roleMapping.set(sourceGuildId, targetGuildId);
            if (opts.cloneRoles && !this.stopped) {
                this.log("Cloning roles...");
                const sourceRoles = getGuildRolesList(sourceGuildId)
                    .filter((r) => r.name !== "@everyone" && !r.managed && r.id !== sourceGuildId)
                    .sort((a, b) => (b.position ?? 0) - (a.position ?? 0));
                for (const role of sourceRoles) {
                    if (this.stopped)
                        break;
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
                        if (newRole?.id)
                            roleMapping.set(role.id, newRole.id);
                        created++;
                        this.log(`Created role: ${role.name}`);
                        await delay(2500);
                    }
                    catch (e) {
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
                    .filter((c) => c.type === 4)
                    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
                const children = sourceChannels
                    .filter((c) => c.type !== 4)
                    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
                const categoryMapping = new Map();
                const mapOverwrites = (ch) => {
                    const overwrites = ch.permissionOverwrites || ch.permission_overwrites;
                    if (!overwrites)
                        return undefined;
                    const list = Array.isArray(overwrites) ? overwrites : Object.values(overwrites);
                    return list
                        .map((ow) => {
                        const targetId = ow.type === 0 ? roleMapping.get(ow.id) : ow.id;
                        if (!targetId)
                            return null;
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
                    if (this.stopped)
                        break;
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
                        if (newCat?.id)
                            categoryMapping.set(cat.id, newCat.id);
                        created++;
                        this.log(`Created category: ${cat.name}`);
                        await delay(2500);
                    }
                    catch (e) {
                        failed++;
                        this.log(`Failed category ${cat.name}: ${e?.message || e}`);
                    }
                }
                for (const ch of children) {
                    if (this.stopped)
                        break;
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
                    }
                    catch (e) {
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
                    if (this.stopped)
                        break;
                    try {
                        const ext = emoji.animated ? "gif" : "png";
                        const url = `https://cdn.discordapp.com/emojis/${emoji.id}.${ext}`;
                        const dataUri = await fetchAsDataUri(url);
                        if (!dataUri)
                            continue;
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
                    }
                    catch (e) {
                        failed++;
                        this.log(`Failed emoji ${emoji.name}: ${e?.message || e}`);
                    }
                }
            }
            // 5. Clone server name & icon
            if (opts.updateInfo && !this.stopped) {
                try {
                    const body = { name: sourceGuild.name };
                    if (sourceGuild.icon) {
                        const ext = sourceGuild.icon.startsWith("a_") ? "gif" : "png";
                        const iconUrl = `https://cdn.discordapp.com/icons/${sourceGuild.id}/${sourceGuild.icon}.${ext}?size=512`;
                        const dataUri = await fetchAsDataUri(iconUrl);
                        if (dataUri)
                            body.icon = dataUri;
                    }
                    await RestAPI.patch({ url: `/guilds/${targetGuildId}`, body });
                    this.log("Updated target server name/icon.");
                }
                catch (e) {
                    failed++;
                    this.log(`Failed server info update: ${e?.message || e}`);
                }
            }
            const summary = this.stopped
                ? `Cloner stopped (${created} created, ${failed} failed).`
                : `Cloning complete! Created ${created} items (${failed} failed).`;
            this.log(summary);
            return summary;
        }
        finally {
            this.running = false;
        }
    }
}
const serverCloner = new ServerClonerRunner();const afkCooldowns = new Map();
const mimicTimers = new Map();
const autoMsgTimers = new Map();
const timedMsgTimeouts = new Map();
function addMimic(targetId) {
    removeMimic(targetId);
    const timer = setTimeout(() => {
        mimicTimers.delete(targetId);
    }, 10 * 60 * 1000);
    mimicTimers.set(targetId, timer);
}
function removeMimic(targetId) {
    const existing = mimicTimers.get(targetId);
    if (existing) {
        clearTimeout(existing);
        mimicTimers.delete(targetId);
    }
}
function clearAllMimics() {
    for (const timer of mimicTimers.values())
        clearTimeout(timer);
    mimicTimers.clear();
}
async function handleMimic(message) {
    const selfId = getCurrentUserId();
    if (!selfId || !message?.author || message.author.id === selfId)
        return;
    if (mimicTimers.has(message.author.id) && message.content?.trim()) {
        await sendChannelMessage(message.channel_id, message.content).catch(() => { });
    }
}
async function handleAfk(message, channel) {
    const selfId = getCurrentUserId();
    if (!selfId || !message?.author || message.author.id === selfId || message.author.bot)
        return;
    const isMention = Array.isArray(message.mentions) && message.mentions.some((u) => u?.id === selfId);
    const isDm = !message.guild_id && channel?.type === 1;
    if (!isMention && !isDm)
        return;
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
            await sendChannelMessage(message.channel_id, afk.reason || "I'm currently AFK.", message.id).catch(() => { });
        }
    }
}
async function handleAutoReactions(message) {
    const selfId = getCurrentUserId();
    if (!message?.author || (message.author.bot && message.author.id !== selfId))
        return;
    if (!message.guild_id)
        return;
    const cfg = getStorage().reactions;
    const enabled = cfg.enabledChannels.includes(message.channel_id) ||
        cfg.enabledServers.includes(message.guild_id) ||
        cfg.global;
    if (!enabled)
        return;
    const userEmojis = cfg.userTriggers?.[message.author.id];
    if (Array.isArray(userEmojis)) {
        for (const emoji of userEmojis) {
            await addReaction(message.channel_id, message.id, emoji).catch(() => { });
        }
    }
    const lower = (message.content || "").toLowerCase();
    for (const [trigger, emojis] of Object.entries(cfg.textTriggers || {})) {
        if (trigger && lower.includes(trigger.toLowerCase()) && Array.isArray(emojis)) {
            for (const emoji of emojis) {
                await addReaction(message.channel_id, message.id, emoji).catch(() => { });
            }
        }
    }
}
async function handleMirror(message) {
    const selfId = getCurrentUserId();
    if (!message?.author || message.author.id === selfId)
        return;
    const rule = getStorage().mirrors?.[message.channel_id];
    if (!rule)
        return;
    const authorName = message.author.global_name || message.author.username || "User";
    const text = message.content || "";
    const attachmentUrls = Array.isArray(message.attachments)
        ? message.attachments.map((a) => a.url).filter(Boolean)
        : [];
    const combined = [text, ...attachmentUrls].filter(Boolean).join("\n");
    if (!combined)
        return;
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
        }).catch(() => { });
    }
    else if (rule.targetId) {
        await sendChannelMessage(rule.targetId, `**${authorName}**: ${combined}`).catch(() => { });
    }
}
async function handleWelcomer(event) {
    const guildId = event?.guildId;
    const user = event?.user;
    if (!guildId || !user?.id)
        return;
    const setup = getStorage().welcomer?.[guildId];
    if (!setup?.channelId || !setup?.textMessage)
        return;
    const guild = getGuildStore()?.getGuild?.(guildId);
    const channel = getChannelStore()?.getChannel?.(setup.channelId);
    if (!channel)
        return;
    const text = setup.textMessage
        .replace(/{user}/gi, `<@${user.id}>`)
        .replace(/{server}/gi, guild?.name || "Server")
        .replace(/{count}/gi, String(guild?.memberCount ?? ""));
    await sendChannelMessage(setup.channelId, text).catch(() => { });
}
function unitToMs(interval, unit) {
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
function syncSchedulers() {
    stopSchedulers();
    const s = getStorage();
    for (const rule of s.autoMsg) {
        if (!rule.channelId || !rule.message)
            continue;
        const ms = unitToMs(rule.interval, rule.unit);
        const timer = setInterval(() => {
            sendChannelMessage(rule.channelId, rule.message).catch(() => { });
        }, ms);
        autoMsgTimers.set(rule.id, timer);
    }
    const now = Date.now();
    for (const item of s.timedMsg) {
        if (!item.channelId || !item.message || !item.triggerAt)
            continue;
        const wait = item.triggerAt - now;
        if (wait <= 0)
            continue;
        const timeout = setTimeout(async () => {
            await sendChannelMessage(item.channelId, item.message).catch(() => { });
            const store = getStorage();
            store.timedMsg = store.timedMsg.filter((t) => t.id !== item.id);
            timedMsgTimeouts.delete(item.id);
        }, wait);
        timedMsgTimeouts.set(item.id, timeout);
    }
}
function stopSchedulers() {
    for (const t of autoMsgTimers.values())
        clearInterval(t);
    autoMsgTimers.clear();
    for (const t of timedMsgTimeouts.values())
        clearTimeout(t);
    timedMsgTimeouts.clear();
}function getArg(args, name) {
    return args.find((a) => a.name === name)?.value;
}
function registerChroloCommands() {
    const unreg = [];
    // /chrolo — Help & Status
    unreg.push(commands.registerCommand({
        name: "chrolo",
        description: "Chrolo Revenge plugin status & command guide",
        execute: (_args, ctx) => {
            const s = getStorage();
            const lines = [
                "**Chrolo (Revenge Edition)**",
                `Master: \`${s.masterEnabled ? "ON" : "OFF"}\` | AFK: \`${s.afk.isOn ? "ON" : "OFF"}\` | RPC: \`${s.rpc.enabled ? "ON" : "OFF"}\` | AI Global: \`${s.ai.global ? "ON" : "OFF"}\``,
                "",
                "**Slash Commands:**",
                "`/chrolo-calc` `/chrolo-currency` `/chrolo-ip` `/chrolo-ai` `/chrolo-img`",
                "`/chrolo-afk` `/chrolo-rpc` `/chrolo-quests` `/chrolo-clone` `/chrolo-purge`",
                "`/chrolo-mimic` `/chrolo-waifu` `/chrolo-dm` `/chrolo-say` `/chrolo-clip`",
                "",
                "Open **Plugin Settings** for full AI, RPC, Cloner, Quests, AutoMsg, Reactions, Mirrors, Clipboard & Welcomer panels.",
            ];
            sendEphemeral(ctx.channel.id, lines.join("\n"));
        },
    }));
    // /chrolo-calc
    unreg.push(commands.registerCommand({
        name: "chrolo-calc",
        description: "Evaluate a math expression",
        options: [
            { name: "expression", description: "Math expression (e.g. (5+3)*2)", type: 3, required: true },
            { name: "send", description: "Send result publicly to chat", type: 5, required: false },
        ],
        execute: async (args, ctx) => {
            const expr = getArg(args, "expression") || "";
            const pub = Boolean(getArg(args, "send"));
            const res = evaluateMath(expr);
            const output = res === null ? `Could not evaluate \`${expr}\`.` : `\`${expr}\` = **${res}**`;
            if (pub && res !== null) {
                await sendChannelMessage(ctx.channel.id, res.toString());
            }
            else {
                sendEphemeral(ctx.channel.id, output);
            }
        },
    }));
    // /chrolo-currency
    unreg.push(commands.registerCommand({
        name: "chrolo-currency",
        description: "Convert fiat or crypto currency",
        options: [
            { name: "amount", description: "Amount to convert", type: 3, required: true },
            { name: "from", description: "Source currency (e.g. USD, BTC)", type: 3, required: true },
            { name: "to", description: "Target currency (e.g. INR, EUR)", type: 3, required: true },
            { name: "send", description: "Send publicly", type: 5, required: false },
        ],
        execute: async (args, ctx) => {
            const amount = parseFloat(getArg(args, "amount") || "1");
            const from = getArg(args, "from") || "USD";
            const to = getArg(args, "to") || "INR";
            const pub = Boolean(getArg(args, "send"));
            if (isNaN(amount)) {
                sendEphemeral(ctx.channel.id, "Invalid amount.");
                return;
            }
            const res = await convertCurrency(amount, from, to);
            if (!res) {
                sendEphemeral(ctx.channel.id, `Could not convert ${from} to ${to}.`);
                return;
            }
            if (pub)
                await sendChannelMessage(ctx.channel.id, res);
            else
                sendEphemeral(ctx.channel.id, res);
        },
    }));
    // /chrolo-ip
    unreg.push(commands.registerCommand({
        name: "chrolo-ip",
        description: "Look up IP address or domain geolocation",
        options: [
            { name: "target", description: "IP address or domain", type: 3, required: true },
            { name: "send", description: "Send publicly", type: 5, required: false },
        ],
        execute: async (args, ctx) => {
            const target = getArg(args, "target") || "";
            const pub = Boolean(getArg(args, "send"));
            try {
                const res = await lookupIp(target);
                if (pub)
                    await sendChannelMessage(ctx.channel.id, res);
                else
                    sendEphemeral(ctx.channel.id, res);
            }
            catch (e) {
                sendEphemeral(ctx.channel.id, `IP lookup error: ${e?.message || e}`);
            }
        },
    }));
    // /chrolo-afk
    unreg.push(commands.registerCommand({
        name: "chrolo-afk",
        description: "Toggle AFK auto-reply mode",
        options: [
            { name: "enabled", description: "Turn AFK on or off", type: 5, required: true },
            { name: "reason", description: "Optional AFK message", type: 3, required: false },
        ],
        execute: (args, ctx) => {
            const enabled = Boolean(getArg(args, "enabled"));
            const reason = getArg(args, "reason");
            const afk = getStorage().afk;
            afk.isOn = enabled;
            if (reason !== undefined)
                afk.reason = reason;
            if (enabled)
                afk.startTime = Date.now();
            sendEphemeral(ctx.channel.id, `AFK is now **${enabled ? "ON" : "OFF"}**${enabled ? ` (${afk.reason})` : ""}.`);
        },
    }));
    // /chrolo-ai
    unreg.push(commands.registerCommand({
        name: "chrolo-ai",
        description: "Ask Chrolo AI or toggle AI auto-reply in this channel",
        options: [
            { name: "prompt", description: "Prompt to ask AI", type: 3, required: false },
            { name: "toggle_channel", description: "Toggle AI auto-reply in this channel", type: 5, required: false },
            { name: "send", description: "Send AI reply publicly to chat", type: 5, required: false },
        ],
        execute: async (args, ctx) => {
            const prompt = getArg(args, "prompt");
            const toggleCh = getArg(args, "toggle_channel");
            const pub = Boolean(getArg(args, "send"));
            const s = getStorage();
            if (toggleCh) {
                const idx = s.ai.enabledChannels.indexOf(ctx.channel.id);
                if (idx >= 0) {
                    s.ai.enabledChannels.splice(idx, 1);
                    sendEphemeral(ctx.channel.id, "AI auto-reply **disabled** for this channel.");
                }
                else {
                    s.ai.enabledChannels.push(ctx.channel.id);
                    sendEphemeral(ctx.channel.id, "AI auto-reply **enabled** for this channel (on mention).");
                }
                if (!prompt)
                    return;
            }
            if (!prompt) {
                sendEphemeral(ctx.channel.id, "Provide a `prompt` or set `toggle_channel: true`.");
                return;
            }
            const selfId = getCurrentUserId() || "self";
            try {
                const reply = await generateAiReply(selfId, prompt);
                if (pub)
                    await sendChannelMessage(ctx.channel.id, reply);
                else
                    sendEphemeral(ctx.channel.id, reply);
            }
            catch (e) {
                sendEphemeral(ctx.channel.id, `AI error: ${e?.message || e}`);
            }
        },
    }));
    // /chrolo-img
    unreg.push(commands.registerCommand({
        name: "chrolo-img",
        description: "Generate an image with Nvidia SD3 Medium",
        options: [{ name: "prompt", description: "Image generation prompt", type: 3, required: true }],
        execute: async (args, ctx) => {
            const prompt = getArg(args, "prompt") || "";
            sendEphemeral(ctx.channel.id, `Generating image for: \`${prompt}\`...`);
            try {
                await generateNvidiaImage(prompt, ctx.channel.id);
            }
            catch (e) {
                sendEphemeral(ctx.channel.id, `Image error: ${e?.message || e}`);
            }
        },
    }));
    // /chrolo-rpc
    unreg.push(commands.registerCommand({
        name: "chrolo-rpc",
        description: "Control Chrolo Rich Presence or Game Spoofing",
        options: [
            { name: "enabled", description: "Enable or disable RPC", type: 5, required: true },
            { name: "game", description: "Game spoof key (e.g. minecraft, valorant, cs2, none)", type: 3, required: false },
            { name: "name", description: "Custom activity name", type: 3, required: false },
            { name: "details", description: "Custom details line", type: 3, required: false },
        ],
        execute: (args, ctx) => {
            const enabled = Boolean(getArg(args, "enabled"));
            const game = getArg(args, "game");
            const name = getArg(args, "name");
            const details = getArg(args, "details");
            const { rpc } = getStorage();
            rpc.enabled = enabled;
            if (game !== undefined) {
                const key = game.toLowerCase();
                if (key === "none" || key === "off") {
                    rpc.gameSpoofing = false;
                    rpc.selectedGame = "none";
                }
                else if (SPOOF_GAMES[key]) {
                    rpc.gameSpoofing = true;
                    rpc.selectedGame = key;
                }
            }
            if (name !== undefined)
                rpc.name = name;
            if (details !== undefined)
                rpc.details = details;
            if (enabled) {
                startRpcLoop();
                applyRpc();
                sendEphemeral(ctx.channel.id, `RPC **enabled** (${rpc.gameSpoofing ? `Spoofing ${rpc.selectedGame}` : rpc.name}).`);
            }
            else {
                stopRpcLoop();
                clearRpc();
                sendEphemeral(ctx.channel.id, "RPC **disabled**.");
            }
        },
    }));
    // /chrolo-quests
    unreg.push(commands.registerCommand({
        name: "chrolo-quests",
        description: "Auto-complete active Discord quests",
        options: [
            { name: "action", description: "start | stop | list", type: 3, required: false },
        ],
        execute: async (args, ctx) => {
            const action = (getArg(args, "action") || "start").toLowerCase();
            if (action === "stop") {
                questRunner.stopAll();
                sendEphemeral(ctx.channel.id, "Stopped Quest runner.");
                return;
            }
            if (action === "list") {
                try {
                    const valid = questRunner.filterValid(await questRunner.fetchQuests());
                    if (!valid.length) {
                        sendEphemeral(ctx.channel.id, "No active incomplete quests found.");
                        return;
                    }
                    const lines = valid.map((q) => `• **${q.config.messages?.quest_name || q.config.application?.name}** (\`${q.id}\`)`);
                    sendEphemeral(ctx.channel.id, lines.join("\n"));
                }
                catch (e) {
                    sendEphemeral(ctx.channel.id, `Quest fetch failed: ${e?.message || e}`);
                }
                return;
            }
            sendEphemeral(ctx.channel.id, "Started Quest auto-completer. Check Plugin Settings -> Tools for live logs.");
            questRunner.runAllValid();
        },
    }));
    // /chrolo-clone
    unreg.push(commands.registerCommand({
        name: "chrolo-clone",
        description: "Clone a server structure into a target server",
        options: [
            { name: "source_guild_id", description: "Source Server ID (or 'stop')", type: 3, required: true },
            { name: "target_guild_id", description: "Target Server ID", type: 3, required: false },
        ],
        execute: async (args, ctx) => {
            const src = getArg(args, "source_guild_id") || "";
            const dst = getArg(args, "target_guild_id") || "";
            if (src.toLowerCase() === "stop") {
                serverCloner.stop();
                sendEphemeral(ctx.channel.id, "Sent stop signal to Server Cloner.");
                return;
            }
            if (!dst) {
                sendEphemeral(ctx.channel.id, "Provide both `source_guild_id` and `target_guild_id`.");
                return;
            }
            sendEphemeral(ctx.channel.id, "Server Cloner started. Check Plugin Settings -> Tools for live progress.");
            serverCloner.cloneServer(src, dst).catch((e) => {
                sendEphemeral(ctx.channel.id, `Cloner error: ${e?.message || e}`);
            });
        },
    }));
    // /chrolo-purge
    unreg.push(commands.registerCommand({
        name: "chrolo-purge",
        description: "Delete your own recent messages in this channel",
        options: [{ name: "count", description: "Number of own messages to delete (1-50)", type: 4, required: true }],
        execute: async (args, ctx) => {
            const count = Math.min(50, Math.max(1, getArg(args, "count") || 5));
            const selfId = getCurrentUserId();
            const RestAPI = getRestAPI();
            if (!selfId || !RestAPI?.get) {
                sendEphemeral(ctx.channel.id, "RestAPI unavailable.");
                return;
            }
            sendEphemeral(ctx.channel.id, `Purging up to ${count} of your messages...`);
            try {
                const res = await RestAPI.get({ url: `/channels/${ctx.channel.id}/messages?limit=100` });
                const msgs = res?.body ?? res ?? [];
                const own = msgs.filter((m) => m?.author?.id === selfId).slice(0, count);
                let deleted = 0;
                for (const m of own) {
                    await deleteMessage(ctx.channel.id, m.id).catch(() => { });
                    deleted++;
                    await delay(800);
                }
                sendEphemeral(ctx.channel.id, `Purged ${deleted} message(s).`);
            }
            catch (e) {
                sendEphemeral(ctx.channel.id, `Purge failed: ${e?.message || e}`);
            }
        },
    }));
    // /chrolo-mimic
    unreg.push(commands.registerCommand({
        name: "chrolo-mimic",
        description: "Mimic a user's messages for 10 minutes",
        options: [
            { name: "user", description: "Target user", type: 6, required: true },
            { name: "off", description: "Stop mimicking this user", type: 5, required: false },
        ],
        execute: (args, ctx) => {
            const userId = getArg(args, "user");
            const off = Boolean(getArg(args, "off"));
            if (!userId)
                return;
            if (off) {
                removeMimic(userId);
                sendEphemeral(ctx.channel.id, `Stopped mimicking <@${userId}>.`);
            }
            else {
                if (userId === getCurrentUserId()) {
                    sendEphemeral(ctx.channel.id, "Cannot mimic yourself.");
                    return;
                }
                addMimic(userId);
                sendEphemeral(ctx.channel.id, `Mimicking <@${userId}> for 10 minutes.`);
            }
        },
    }));
    // /chrolo-waifu
    unreg.push(commands.registerCommand({
        name: "chrolo-waifu",
        description: "Fetch anime/reaction image (waifu, neko, hug, kiss, pat, slap, ...)",
        options: [
            { name: "action", description: "Action name (default: waifu)", type: 3, required: false },
            { name: "send", description: "Send publicly to chat", type: 5, required: false },
        ],
        execute: async (args, ctx) => {
            const action = (getArg(args, "action") || "waifu").toLowerCase();
            const pub = Boolean(getArg(args, "send"));
            const isNsfw = ctx.channel.guild_id ? Boolean(ctx.channel.nsfw) : true;
            if (!WAIFU_ACTIONS.some((a) => a.name === action)) {
                sendEphemeral(ctx.channel.id, `Available actions: ${WAIFU_ACTIONS.map((a) => `\`${a.name}\``).join(", ")}`);
                return;
            }
            try {
                const url = await fetchWaifuMedia(action, isNsfw);
                if (!url) {
                    sendEphemeral(ctx.channel.id, "No image found (or NSFW action used in SFW channel).");
                    return;
                }
                if (pub)
                    await sendChannelMessage(ctx.channel.id, url);
                else
                    sendEphemeral(ctx.channel.id, url);
            }
            catch (e) {
                sendEphemeral(ctx.channel.id, `Fetch error: ${e?.message || e}`);
            }
        },
    }));
    // /chrolo-dm
    unreg.push(commands.registerCommand({
        name: "chrolo-dm",
        description: "Send a DM to a user ID",
        options: [
            { name: "user_id", description: "Recipient User ID", type: 3, required: true },
            { name: "message", description: "Message text", type: 3, required: true },
        ],
        execute: async (args, ctx) => {
            const userId = getArg(args, "user_id") || "";
            const message = getArg(args, "message") || "";
            try {
                await sendDirectMessage(userId, message);
                sendEphemeral(ctx.channel.id, `DM sent to \`${userId}\`.`);
            }
            catch (e) {
                sendEphemeral(ctx.channel.id, `DM failed: ${e?.message || e}`);
            }
        },
    }));
    // /chrolo-say
    unreg.push(commands.registerCommand({
        name: "chrolo-say",
        description: "Send plain text to the current channel",
        options: [{ name: "text", description: "Message text", type: 3, required: true }],
        execute: async (args, ctx) => {
            const text = getArg(args, "text") || "";
            if (!text.trim())
                return;
            await sendChannelMessage(ctx.channel.id, text);
        },
    }));
    // /chrolo-clip
    unreg.push(commands.registerCommand({
        name: "chrolo-clip",
        description: "Send a saved clipboard snippet",
        options: [
            { name: "trigger", description: "Snippet trigger key (omit to list)", type: 3, required: false },
        ],
        execute: async (args, ctx) => {
            const trigger = getArg(args, "trigger");
            const triggers = getStorage().clipboard.triggers;
            if (!trigger) {
                const keys = Object.keys(triggers);
                sendEphemeral(ctx.channel.id, keys.length ? `Saved triggers: ${keys.map((k) => `\`${k}\``).join(", ")}` : "No clipboard triggers saved.");
                return;
            }
            const value = triggers[trigger];
            if (!value) {
                sendEphemeral(ctx.channel.id, `Trigger \`${trigger}\` not found.`);
                return;
            }
            await sendChannelMessage(ctx.channel.id, value);
        },
    }));
    return unreg;
}
async function handleChatPrefixCommand(message) {
    const s = getStorage();
    if (!s.utilities.chatPrefixCommands)
        return false;
    const prefix = s.prefix || "!";
    const content = message.content || "";
    if (!content.startsWith(prefix))
        return false;
    const parts = content.slice(prefix.length).trim().split(/\s+/);
    const cmd = parts.shift()?.toLowerCase();
    if (!cmd)
        return false;
    const channelId = message.channel_id;
    const selfId = getCurrentUserId();
    const clipResponse = s.clipboard.triggers[cmd];
    if (clipResponse) {
        if (message.author?.id === selfId) {
            await deleteMessage(channelId, message.id).catch(() => { });
        }
        await sendChannelMessage(channelId, clipResponse);
        return true;
    }
    if (cmd === "ping") {
        await sendChannelMessage(channelId, "Pong! (Revenge client-side)");
        return true;
    }
    if (cmd === "say" && parts.length > 0) {
        if (message.author?.id === selfId) {
            await deleteMessage(channelId, message.id).catch(() => { });
        }
        await sendChannelMessage(channelId, parts.join(" "));
        return true;
    }
    return false;
}const { ScrollView, View, Text, TouchableOpacity } = common.ReactNative;
const { FormSection, FormRow, FormSwitchRow, FormInput, FormDivider } = components.Forms;
const TABS = [
    { key: "general", label: "General" },
    { key: "ai", label: "AI" },
    { key: "rpc", label: "RPC" },
    { key: "tools", label: "Quests/Clone" },
    { key: "auto", label: "Automation" },
];
function ActionButton({ title, onPress, danger = false, }) {
    return (common.React.createElement(TouchableOpacity, { onPress: onPress, style: {
            backgroundColor: danger ? "#DA373C" : "#5865F2",
            paddingVertical: 10,
            paddingHorizontal: 14,
            borderRadius: 8,
            alignItems: "center",
            marginHorizontal: 16,
            marginVertical: 6,
        } },
        common.React.createElement(Text, { style: { color: "#FFFFFF", fontWeight: "700", fontSize: 14 } }, title)));
}
function parseCsvList(raw) {
    return raw
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
}
function Settings() {
    const s = storage.useProxy(getStorage());
    const [tab, setTab] = common.React.useState("general");
    const [, forceUpdate] = common.React.useReducer((x) => x + 1, 0);
    // Tools inputs
    const [cloneSrc, setCloneSrc] = common.React.useState("");
    const [cloneDst, setCloneDst] = common.React.useState("");
    const [cloneDelCh, setCloneDelCh] = common.React.useState(true);
    const [cloneDelRoles, setCloneDelRoles] = common.React.useState(true);
    const [cloneEmojis, setCloneEmojis] = common.React.useState(false);
    const [cloneInfo, setCloneInfo] = common.React.useState(false);
    // Automation inputs
    const [clipKey, setClipKey] = common.React.useState("");
    const [clipVal, setClipVal] = common.React.useState("");
    const [reactTrigger, setReactTrigger] = common.React.useState("");
    const [reactEmoji, setReactEmoji] = common.React.useState("");
    const [autoCh, setAutoCh] = common.React.useState("");
    const [autoMsgText, setAutoMsgText] = common.React.useState("");
    const [autoInterval, setAutoInterval] = common.React.useState("30");
    const [mirrorSrc, setMirrorSrc] = common.React.useState("");
    const [mirrorDst, setMirrorDst] = common.React.useState("");
    const [mirrorWebhook, setMirrorWebhook] = common.React.useState("");
    const [welcomeGuild, setWelcomeGuild] = common.React.useState("");
    const [welcomeCh, setWelcomeCh] = common.React.useState("");
    const [welcomeText, setWelcomeText] = common.React.useState("Welcome {user} to {server}! Member #{count}");
    common.React.useEffect(() => {
        const unsubQ = questRunner.subscribe(forceUpdate);
        const unsubC = serverCloner.subscribe(forceUpdate);
        return () => {
            unsubQ();
            unsubC();
        };
    }, []);
    return (common.React.createElement(ScrollView, { style: { flex: 1 } },
        common.React.createElement(View, { style: {
                flexDirection: "row",
                flexWrap: "wrap",
                paddingHorizontal: 10,
                paddingVertical: 10,
                gap: 6,
            } }, TABS.map((t) => {
            const active = tab === t.key;
            return (common.React.createElement(TouchableOpacity, { key: t.key, onPress: () => setTab(t.key), style: {
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 16,
                    backgroundColor: active ? "#5865F2" : "rgba(128,128,128,0.22)",
                } },
                common.React.createElement(Text, { style: { color: "#FFFFFF", fontWeight: active ? "700" : "500", fontSize: 12 } }, t.label)));
        })),
        tab === "general" && (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(FormSection, { title: "Core" },
                common.React.createElement(FormSwitchRow, { label: "Enable Chrolo", subLabel: "Master switch for chat handlers, AFK, AI, and automations.", value: s.masterEnabled, onValueChange: (v) => {
                        s.masterEnabled = v;
                    } }),
                common.React.createElement(FormSwitchRow, { label: "Self-Only Chat Triggers", subLabel: "Only your own messages can trigger utilities (calc, currency, IP, IG/YT).", value: s.allowSelfOnly, onValueChange: (v) => {
                        s.allowSelfOnly = v;
                    } }),
                common.React.createElement(FormSwitchRow, { label: "Enable Legacy Prefix Commands", subLabel: "Allows !ping, !say, and !<clipboard> in chat in addition to /chrolo-* slash commands.", value: s.utilities.chatPrefixCommands, onValueChange: (v) => {
                        s.utilities.chatPrefixCommands = v;
                    } }),
                common.React.createElement(FormInput, { title: "Chat Prefix", value: s.prefix, placeholder: "!", onChange: (v) => {
                        s.prefix = v || "!";
                    } }),
                !s.allowSelfOnly && (common.React.createElement(FormInput, { title: "Allowed User IDs (comma separated)", value: s.allowedUsers.join(", "), placeholder: "123456789012345678", onChange: (v) => {
                        s.allowedUsers = parseCsvList(v);
                    } }))),
            common.React.createElement(FormSection, { title: "Chat Utilities" },
                common.React.createElement(FormSwitchRow, { label: "Auto Calculator", subLabel: "Evaluate math expressions like 25*(4+2) sent in chat.", value: s.utilities.calculator, onValueChange: (v) => {
                        s.utilities.calculator = v;
                    } }),
                common.React.createElement(FormSwitchRow, { label: "Currency Converter", subLabel: "Convert phrases like '10 usd to inr' or '0.5 btc in usd'.", value: s.utilities.currency, onValueChange: (v) => {
                        s.utilities.currency = v;
                    } }),
                common.React.createElement(FormSwitchRow, { label: "IP Lookup", subLabel: "Reply to 'ip 1.1.1.1' with geolocation details.", value: s.utilities.ip, onValueChange: (v) => {
                        s.utilities.ip = v;
                    } }),
                common.React.createElement(FormSwitchRow, { label: "Instagram Embed Fix", subLabel: "Reply with kkinstagram.com links for Instagram posts/reels.", value: s.utilities.igFix, onValueChange: (v) => {
                        s.utilities.igFix = v;
                    } }),
                common.React.createElement(FormSwitchRow, { label: "YouTube Embed Fix", subLabel: "Reply with koutube.com links for YouTube URLs.", value: s.utilities.ytFix, onValueChange: (v) => {
                        s.utilities.ytFix = v;
                    } })),
            common.React.createElement(FormSection, { title: "AFK Mode" },
                common.React.createElement(FormSwitchRow, { label: "AFK Auto-Reply", subLabel: "Automatically reply when mentioned or DMed (5 min cooldown per user).", value: s.afk.isOn, onValueChange: (v) => {
                        s.afk.isOn = v;
                        if (v)
                            s.afk.startTime = Date.now();
                    } }),
                common.React.createElement(FormInput, { title: "AFK Reason", value: s.afk.reason, placeholder: "I'm currently AFK.", onChange: (v) => {
                        s.afk.reason = v;
                    } }),
                common.React.createElement(FormSwitchRow, { label: "Log Mentions & DMs", subLabel: `Stored logs: ${s.afk.logs.length}/50`, value: s.afk.logsEnabled, onValueChange: (v) => {
                        s.afk.logsEnabled = v;
                    } }),
                s.afk.logs.length > 0 && (common.React.createElement(common.React.Fragment, null,
                    common.React.createElement(View, { style: { paddingHorizontal: 16, paddingVertical: 6 } },
                        common.React.createElement(components.Codeblock, null, s.afk.logs
                            .slice(0, 8)
                            .map((l) => `[${l.time}] ${l.user} (${l.guild}/#${l.channel}): ${l.content}`)
                            .join("\n"))),
                    common.React.createElement(ActionButton, { title: "Clear AFK Logs", danger: true, onPress: () => {
                            s.afk.logs = [];
                            toasts.showToast("AFK logs cleared");
                        } })))))),
        tab === "ai" && (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(FormSection, { title: "AI Auto-Reply" },
                common.React.createElement(FormSwitchRow, { label: "Global AI Mode", subLabel: "Reply to incoming messages everywhere (use cautiously).", value: s.ai.global, onValueChange: (v) => {
                        s.ai.global = v;
                    } }),
                common.React.createElement(FormSwitchRow, { label: "Disable Reply Ping", subLabel: "Send AI responses without replying/pinging the user.", value: s.ai.disablePing, onValueChange: (v) => {
                        s.ai.disablePing = v;
                    } }),
                common.React.createElement(FormInput, { title: "AI Name", value: s.ai.aiName, onChange: (v) => {
                        s.ai.aiName = v;
                    } }),
                common.React.createElement(FormInput, { title: "Personality", value: s.ai.personality, onChange: (v) => {
                        s.ai.personality = v;
                    } }),
                common.React.createElement(FormInput, { title: "Backstory", value: s.ai.backstory, onChange: (v) => {
                        s.ai.backstory = v;
                    } }),
                common.React.createElement(FormInput, { title: "Rules", value: s.ai.rules, onChange: (v) => {
                        s.ai.rules = v;
                    } })),
            common.React.createElement(FormSection, { title: "Targeting (Comma-Separated IDs)" },
                common.React.createElement(FormInput, { title: "Enabled Channels (Mention)", value: s.ai.enabledChannels.join(", "), placeholder: "Channel IDs...", onChange: (v) => {
                        s.ai.enabledChannels = parseCsvList(v);
                    } }),
                common.React.createElement(FormInput, { title: "Free-Will Channels (Always Reply)", value: s.ai.freeWillChannels.join(", "), placeholder: "Channel IDs...", onChange: (v) => {
                        s.ai.freeWillChannels = parseCsvList(v);
                    } }),
                common.React.createElement(FormInput, { title: "Enabled Servers (Mention)", value: s.ai.enabledServers.join(", "), placeholder: "Guild IDs...", onChange: (v) => {
                        s.ai.enabledServers = parseCsvList(v);
                    } }),
                common.React.createElement(FormInput, { title: "DM User IDs", value: s.ai.dmUsers.join(", "), placeholder: "User IDs...", onChange: (v) => {
                        s.ai.dmUsers = parseCsvList(v);
                    } }),
                common.React.createElement(FormInput, { title: "Blocked User IDs", value: s.ai.blockedUsers.join(", "), placeholder: "User IDs...", onChange: (v) => {
                        s.ai.blockedUsers = parseCsvList(v);
                    } })),
            common.React.createElement(FormSection, { title: "Providers & Keys" },
                common.React.createElement(FormInput, { title: "Chat Completions Endpoint", value: s.ai.endpoint, onChange: (v) => {
                        s.ai.endpoint = v;
                    } }),
                common.React.createElement(FormInput, { title: "Chat Model", value: s.ai.model, onChange: (v) => {
                        s.ai.model = v;
                    } }),
                common.React.createElement(FormInput, { title: "Chat API Key (optional)", value: s.ai.apiKey, placeholder: "Bearer token if required", onChange: (v) => {
                        s.ai.apiKey = v;
                    } }),
                common.React.createElement(FormInput, { title: "Nvidia SD3 API Key (/chrolo-img)", value: s.ai.nvidiaApiKey, placeholder: "nvapi-...", onChange: (v) => {
                        s.ai.nvidiaApiKey = v;
                    } }),
                common.React.createElement(ActionButton, { title: "Clear AI Chat History", danger: true, onPress: () => {
                        s.ai.history = {};
                        toasts.showToast("AI conversation history cleared");
                    } })))),
        tab === "rpc" && (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(FormSection, { title: "Rich Presence" },
                common.React.createElement(FormSwitchRow, { label: "Enable Custom RPC", subLabel: "Dispatches LOCAL_ACTIVITY_UPDATE inside Discord.", value: s.rpc.enabled, onValueChange: (v) => {
                        s.rpc.enabled = v;
                        if (v)
                            startRpcLoop();
                        else {
                            stopRpcLoop();
                            clearRpc();
                        }
                    } }),
                common.React.createElement(FormSwitchRow, { label: "Game Spoofing Mode", subLabel: `Active game: ${s.rpc.selectedGame}`, value: s.rpc.gameSpoofing, onValueChange: (v) => {
                        s.rpc.gameSpoofing = v;
                        if (s.rpc.enabled)
                            applyRpc();
                    } }),
                s.rpc.gameSpoofing ? (common.React.createElement(View, { style: { paddingHorizontal: 12, paddingVertical: 6 } }, Object.entries(SPOOF_GAMES).map(([key, g]) => (common.React.createElement(FormRow, { key: key, label: g.name, subLabel: s.rpc.selectedGame === key ? "Selected" : "Tap to select", onPress: () => {
                        s.rpc.selectedGame = key;
                        if (s.rpc.enabled)
                            applyRpc();
                        toasts.showToast(`Selected ${g.name}`);
                    } }))))) : (common.React.createElement(common.React.Fragment, null,
                    common.React.createElement(FormInput, { title: "Activity Name", value: s.rpc.name, onChange: (v) => {
                            s.rpc.name = v;
                        } }),
                    common.React.createElement(FormInput, { title: "Application ID (optional)", value: s.rpc.applicationId, onChange: (v) => {
                            s.rpc.applicationId = v;
                        } }),
                    common.React.createElement(FormInput, { title: "Details", value: s.rpc.details, onChange: (v) => {
                            s.rpc.details = v;
                        } }),
                    common.React.createElement(FormInput, { title: "State", value: s.rpc.state, onChange: (v) => {
                            s.rpc.state = v;
                        } }),
                    common.React.createElement(FormInput, { title: "Large Image URL / Asset Key", value: s.rpc.largeImage, onChange: (v) => {
                            s.rpc.largeImage = v;
                        } }),
                    common.React.createElement(FormInput, { title: "Button 1 Label", value: s.rpc.button1Text, onChange: (v) => {
                            s.rpc.button1Text = v;
                        } }),
                    common.React.createElement(FormInput, { title: "Button 1 URL", value: s.rpc.button1Url, onChange: (v) => {
                            s.rpc.button1Url = v;
                        } }))),
                common.React.createElement(ActionButton, { title: "Apply RPC Now", onPress: () => {
                        s.rpc.enabled = true;
                        startRpcLoop();
                        applyRpc();
                        toasts.showToast("RPC applied");
                    } }),
                common.React.createElement(ActionButton, { title: "Clear RPC", danger: true, onPress: () => {
                        s.rpc.enabled = false;
                        stopRpcLoop();
                        clearRpc();
                        toasts.showToast("RPC cleared");
                    } })))),
        tab === "tools" && (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(FormSection, { title: "Discord Quest Auto-Completer" },
                common.React.createElement(FormRow, { label: "Status", subLabel: questRunner.running ? "Running..." : "Idle" }),
                common.React.createElement(ActionButton, { title: questRunner.running ? "Quest Runner Active..." : "Start Active Quests", onPress: () => {
                        if (!questRunner.running)
                            questRunner.runAllValid();
                    } }),
                common.React.createElement(ActionButton, { title: "Stop Quest Runner", danger: true, onPress: () => questRunner.stopAll() }),
                questRunner.logs.length > 0 && (common.React.createElement(View, { style: { paddingHorizontal: 16, paddingBottom: 8 } },
                    common.React.createElement(components.Codeblock, null, questRunner.logs.slice(0, 12).join("\n"))))),
            common.React.createElement(FormSection, { title: "Server Cloner" },
                common.React.createElement(FormInput, { title: "Source Guild ID", value: cloneSrc, placeholder: "Guild ID to copy from", onChange: setCloneSrc }),
                common.React.createElement(FormInput, { title: "Target Guild ID", value: cloneDst, placeholder: "Guild ID to overwrite", onChange: setCloneDst }),
                common.React.createElement(FormSwitchRow, { label: "Delete Existing Target Channels", value: cloneDelCh, onValueChange: setCloneDelCh }),
                common.React.createElement(FormSwitchRow, { label: "Delete Existing Target Roles", value: cloneDelRoles, onValueChange: setCloneDelRoles }),
                common.React.createElement(FormSwitchRow, { label: "Clone Emojis", value: cloneEmojis, onValueChange: setCloneEmojis }),
                common.React.createElement(FormSwitchRow, { label: "Clone Server Name & Icon", value: cloneInfo, onValueChange: setCloneInfo }),
                common.React.createElement(ActionButton, { title: serverCloner.running ? "Cloning in Progress..." : "Start Server Clone", onPress: () => {
                        if (!cloneSrc.trim() || !cloneDst.trim()) {
                            toasts.showToast("Enter both Source and Target Guild IDs");
                            return;
                        }
                        serverCloner
                            .cloneServer(cloneSrc.trim(), cloneDst.trim(), {
                            deleteChannels: cloneDelCh,
                            deleteRoles: cloneDelRoles,
                            cloneEmojis,
                            updateInfo: cloneInfo,
                        })
                            .then((msg) => toasts.showToast(msg))
                            .catch((e) => toasts.showToast(`Clone failed: ${e?.message || e}`));
                    } }),
                common.React.createElement(ActionButton, { title: "Stop Cloner", danger: true, onPress: () => serverCloner.stop() }),
                serverCloner.logs.length > 0 && (common.React.createElement(View, { style: { paddingHorizontal: 16, paddingBottom: 8 } },
                    common.React.createElement(components.Codeblock, null, serverCloner.logs.slice(0, 15).join("\n"))))))),
        tab === "auto" && (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(FormSection, { title: "Clipboard Snippets (/chrolo-clip)" },
                common.React.createElement(FormInput, { title: "Trigger Key", value: clipKey, placeholder: "e.g. rules", onChange: setClipKey }),
                common.React.createElement(FormInput, { title: "Response Text", value: clipVal, placeholder: "Text to send...", onChange: setClipVal }),
                common.React.createElement(ActionButton, { title: "Save Clipboard Snippet", onPress: () => {
                        if (!clipKey.trim() || !clipVal.trim())
                            return;
                        s.clipboard.triggers[clipKey.trim()] = clipVal;
                        setClipKey("");
                        setClipVal("");
                        toasts.showToast("Snippet saved");
                    } }),
                Object.entries(s.clipboard.triggers).map(([k, v]) => (common.React.createElement(FormRow, { key: k, label: k, subLabel: `${String(v).slice(0, 60)} (tap to delete)`, onPress: () => {
                        delete s.clipboard.triggers[k];
                        toasts.showToast(`Deleted ${k}`);
                    } })))),
            common.React.createElement(FormSection, { title: "Auto-Reactions" },
                common.React.createElement(FormSwitchRow, { label: "Global Auto-Reactions", value: s.reactions.global, onValueChange: (v) => {
                        s.reactions.global = v;
                    } }),
                common.React.createElement(FormInput, { title: "Text Trigger (or User ID)", value: reactTrigger, placeholder: "keyword or user ID", onChange: setReactTrigger }),
                common.React.createElement(FormInput, { title: "Emoji (unicode or <:name:id>)", value: reactEmoji, placeholder: "\uD83D\uDD25", onChange: setReactEmoji }),
                common.React.createElement(ActionButton, { title: "Add Text Reaction Trigger", onPress: () => {
                        if (!reactTrigger.trim() || !reactEmoji.trim())
                            return;
                        const list = s.reactions.textTriggers[reactTrigger.trim()] || [];
                        list.push(reactEmoji.trim());
                        s.reactions.textTriggers[reactTrigger.trim()] = list;
                        setReactTrigger("");
                        setReactEmoji("");
                        toasts.showToast("Added text trigger");
                    } }),
                common.React.createElement(ActionButton, { title: "Add User ID Reaction Trigger", onPress: () => {
                        if (!reactTrigger.trim() || !reactEmoji.trim())
                            return;
                        const list = s.reactions.userTriggers[reactTrigger.trim()] || [];
                        list.push(reactEmoji.trim());
                        s.reactions.userTriggers[reactTrigger.trim()] = list;
                        setReactTrigger("");
                        setReactEmoji("");
                        toasts.showToast("Added user trigger");
                    } }),
                Object.entries(s.reactions.textTriggers).map(([k, list]) => (common.React.createElement(FormRow, { key: `txt-${k}`, label: `Text: "${k}"`, subLabel: `${(list || []).join(" ")} (tap to remove)`, onPress: () => {
                        delete s.reactions.textTriggers[k];
                    } }))),
                Object.entries(s.reactions.userTriggers).map(([k, list]) => (common.React.createElement(FormRow, { key: `usr-${k}`, label: `User: ${k}`, subLabel: `${(list || []).join(" ")} (tap to remove)`, onPress: () => {
                        delete s.reactions.userTriggers[k];
                    } })))),
            common.React.createElement(FormSection, { title: "Auto-Message Timers" },
                common.React.createElement(FormInput, { title: "Channel ID", value: autoCh, onChange: setAutoCh }),
                common.React.createElement(FormInput, { title: "Message", value: autoMsgText, onChange: setAutoMsgText }),
                common.React.createElement(FormInput, { title: "Interval (minutes)", value: autoInterval, onChange: setAutoInterval }),
                common.React.createElement(ActionButton, { title: "Add Repeating Message", onPress: () => {
                        const mins = parseInt(autoInterval, 10) || 30;
                        if (!autoCh.trim() || !autoMsgText.trim())
                            return;
                        s.autoMsg.push({
                            id: Date.now().toString(),
                            channelId: autoCh.trim(),
                            message: autoMsgText,
                            interval: mins,
                            unit: "minute",
                        });
                        syncSchedulers();
                        setAutoMsgText("");
                        toasts.showToast("Auto-message scheduled");
                    } }),
                s.autoMsg.map((item) => (common.React.createElement(FormRow, { key: item.id, label: `#${item.channelId} every ${item.interval} ${item.unit}(s)`, subLabel: `${item.message.slice(0, 50)} (tap to remove)`, onPress: () => {
                        s.autoMsg = s.autoMsg.filter((x) => x.id !== item.id);
                        syncSchedulers();
                    } })))),
            common.React.createElement(FormSection, { title: "Channel Mirror" },
                common.React.createElement(FormInput, { title: "Source Channel ID", value: mirrorSrc, onChange: setMirrorSrc }),
                common.React.createElement(FormInput, { title: "Target Channel ID (if no webhook)", value: mirrorDst, onChange: setMirrorDst }),
                common.React.createElement(FormInput, { title: "Webhook URL (optional)", value: mirrorWebhook, onChange: setMirrorWebhook }),
                common.React.createElement(ActionButton, { title: "Save Mirror Rule", onPress: () => {
                        if (!mirrorSrc.trim() || (!mirrorDst.trim() && !mirrorWebhook.trim()))
                            return;
                        s.mirrors[mirrorSrc.trim()] = {
                            sourceId: mirrorSrc.trim(),
                            targetId: mirrorDst.trim(),
                            mode: mirrorWebhook.trim() ? "webhook" : "channel",
                            webhook: mirrorWebhook.trim() || undefined,
                        };
                        setMirrorSrc("");
                        setMirrorDst("");
                        setMirrorWebhook("");
                        toasts.showToast("Mirror added");
                    } }),
                Object.entries(s.mirrors).map(([src, r]) => (common.React.createElement(FormRow, { key: src, label: `${src} -> ${r.mode === "webhook" ? "Webhook" : r.targetId}`, subLabel: "Tap to delete mirror", onPress: () => {
                        delete s.mirrors[src];
                    } })))),
            common.React.createElement(FormSection, { title: "Text Welcomer" },
                common.React.createElement(FormInput, { title: "Guild ID", value: welcomeGuild, onChange: setWelcomeGuild }),
                common.React.createElement(FormInput, { title: "Welcome Channel ID", value: welcomeCh, onChange: setWelcomeCh }),
                common.React.createElement(FormInput, { title: "Message ({user}, {server}, {count})", value: welcomeText, onChange: setWelcomeText }),
                common.React.createElement(ActionButton, { title: "Save Welcomer", onPress: () => {
                        if (!welcomeGuild.trim() || !welcomeCh.trim())
                            return;
                        s.welcomer[welcomeGuild.trim()] = {
                            channelId: welcomeCh.trim(),
                            textMessage: welcomeText,
                        };
                        toasts.showToast("Welcomer saved");
                    } }),
                Object.entries(s.welcomer).map(([gid, w]) => (common.React.createElement(FormRow, { key: gid, label: `Guild ${gid} -> #${w.channelId}`, subLabel: `${w.textMessage} (tap to remove)`, onPress: () => {
                        delete s.welcomer[gid];
                    } })))),
            common.React.createElement(FormDivider, null)))));
}let unregisterCommands = [];
let messageHandler = null;
let memberAddHandler = null;
var index = {
    onLoad() {
        initStorage();
        unregisterCommands = registerChroloCommands();
        startRpcLoop();
        syncSchedulers();
        messageHandler = async (event) => {
            try {
                const s = getStorage();
                if (!s.masterEnabled)
                    return;
                const message = event?.message;
                if (!message?.id || !message?.channel_id)
                    return;
                // Ignore optimistic local sending state until confirmed
                if (event?.optimistic || message.state === "SENDING")
                    return;
                const channel = getChannelStore()?.getChannel?.(message.channel_id);
                const selfId = getCurrentUserId();
                await handleMimic(message);
                await handleMirror(message);
                await handleAutoReactions(message);
                await handleAfk(message, channel);
                await handleAiMessage(message, channel);
                if (message.author?.id && isUserAllowed(message.author.id, selfId)) {
                    const prefixHandled = await handleChatPrefixCommand(message);
                    if (!prefixHandled) {
                        await handleChatUtilities(message, message.channel_id, s.prefix || "!");
                    }
                }
            }
            catch (e) {
                _vendetta.logger.error("MESSAGE_CREATE handler error:", e);
            }
        };
        memberAddHandler = async (event) => {
            try {
                if (!getStorage().masterEnabled)
                    return;
                await handleWelcomer(event);
            }
            catch (e) {
                _vendetta.logger.error("GUILD_MEMBER_ADD handler error:", e);
            }
        };
        common.FluxDispatcher.subscribe("MESSAGE_CREATE", messageHandler);
        common.FluxDispatcher.subscribe("GUILD_MEMBER_ADD", memberAddHandler);
        _vendetta.logger.log("Chrolo Revenge plugin loaded.");
    },
    onUnload() {
        if (messageHandler) {
            common.FluxDispatcher.unsubscribe("MESSAGE_CREATE", messageHandler);
            messageHandler = null;
        }
        if (memberAddHandler) {
            common.FluxDispatcher.unsubscribe("GUILD_MEMBER_ADD", memberAddHandler);
            memberAddHandler = null;
        }
        for (const unreg of unregisterCommands) {
            try {
                unreg();
            }
            catch {
                // ignore
            }
        }
        unregisterCommands = [];
        stopRpcLoop();
        clearRpc();
        stopSchedulers();
        clearAllMimics();
        questRunner.stopAll();
        serverCloner.stop();
        _vendetta.logger.log("Chrolo Revenge plugin unloaded.");
    },
    settings: Settings,
};exports.default=index;Object.defineProperty(exports,'__esModule',{value:true});return exports;})({},vendetta,vendetta.metro.common,vendetta.metro,vendetta.ui.toasts,vendetta.plugin,vendetta.commands,vendetta.storage,vendetta.ui.components);