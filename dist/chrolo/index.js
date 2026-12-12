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
function assertRestSuccess(res) {
    if (res && typeof res === "object" && (res.ok === false || (typeof res.status === "number" && res.status >= 400))) {
        const detail = res?.body?.message || res?.text || `HTTP ${res.status}`;
        const err = new Error(String(detail));
        err.status = res.status;
        err.body = res.body;
        throw err;
    }
    return res?.body ?? res;
}
async function sendChannelMessage(channelId, content, replyMessageId) {
    const mu = getMessageUtil();
    const RestAPI = getRestAPI();
    const nonce = `${Date.now()}${Math.floor(Math.random() * 1000)
        .toString()
        .padStart(3, "0")}`;
    let lastErr = null;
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
            }
            catch (e) {
                lastErr = e;
                _vendetta.logger.warn("RestAPI reply send failed, retrying plain channel message:", e);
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
            }
            catch (e) {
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
            if (res !== undefined)
                return res;
        }
        catch (e) {
            lastErr = e;
            _vendetta.logger.warn("messageUtil.sendMessage fallback failed:", e);
        }
    }
    if (lastErr) {
        throw lastErr;
    }
    if (!RestAPI?.post) {
        throw new Error("Discord RestAPI module unavailable.");
    }
}
function base64ToBytes(base64) {
    const clean = base64.replace(/[^A-Za-z0-9+/=]/g, "");
    const len = clean.length;
    if (!len)
        return new Uint8Array(0);
    if (len % 4 === 1)
        return new Uint8Array(0);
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
        if (clean[i + 2] !== "=" && p < out.length)
            out[p++] = (n >> 8) & 0xff;
        if (clean[i + 3] !== "=" && p < out.length)
            out[p++] = n & 0xff;
    }
    return out;
}
async function sendChannelImage(channelId, opts) {
    const RestAPI = getRestAPI();
    if (!RestAPI?.post) {
        if (opts.sourceUrl) {
            return await sendChannelMessage(channelId, opts.content ? `${opts.content}\n${opts.sourceUrl}` : opts.sourceUrl, opts.replyMessageId);
        }
        throw new Error("Discord RestAPI module unavailable.");
    }
    const rawBytes = opts.bytes || (opts.base64 ? base64ToBytes(opts.base64) : undefined);
    const caption = opts.content || "";
    let lastErr = null;
    // 1. Presigned attachment upload (works cleanly on Android RN without data: URI FormData quirks)
    if (rawBytes && rawBytes.byteLength > 0) {
        try {
            const prep = assertRestSuccess(await RestAPI.post({
                url: `/channels/${channelId}/attachments`,
                body: {
                    files: [{ filename: opts.filename, file_size: rawBytes.byteLength, id: "1" }],
                },
            }));
            const slot = prep?.attachments?.[0];
            if (slot?.upload_url && slot?.upload_filename) {
                const putRes = await fetch(slot.upload_url, {
                    method: "PUT",
                    headers: { "Content-Type": opts.mimeType },
                    body: rawBytes,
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
                    }
                    catch {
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
        }
        catch (e) {
            lastErr = e;
            _vendetta.logger.warn("Presigned attachment upload failed, trying FormData fallback:", e);
        }
    }
    // 2. FormData fallback (when base64 or Blob is present)
    if (opts.base64 && typeof FormData !== "undefined") {
        try {
            const formData = new FormData();
            formData.append("payload_json", JSON.stringify({
                content: caption,
                attachments: [{ id: 0, filename: opts.filename }],
            }));
            formData.append("files[0]", {
                uri: `data:${opts.mimeType};base64,${opts.base64}`,
                name: opts.filename,
                type: opts.mimeType,
            });
            const res = await RestAPI.post({
                url: `/channels/${channelId}/messages`,
                body: formData,
                headers: { "Content-Type": "multipart/form-data" },
            });
            return assertRestSuccess(res);
        }
        catch (e) {
            lastErr = e;
            _vendetta.logger.warn("FormData upload failed:", e);
        }
    }
    // 3. Direct URL fallback (Discord auto-embeds HTTPS image URLs)
    if (opts.sourceUrl) {
        return await sendChannelMessage(channelId, caption ? `${caption}\n${opts.sourceUrl}` : opts.sourceUrl, opts.replyMessageId);
    }
    throw lastErr || new Error("Failed to send generated image.");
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
}
function getDetectedGuilds() {
    const gs = getGuildStore();
    const gcs = getGuildChannelStore();
    const cs = getChannelStore();
    const guildMap = new Map();
    const rawGuilds = gs?.getGuilds?.();
    if (rawGuilds) {
        const vals = rawGuilds instanceof Map ? Array.from(rawGuilds.values()) : Object.values(rawGuilds);
        for (const g of vals) {
            if (g?.id)
                guildMap.set(String(g.id), g);
        }
    }
    if (guildMap.size === 0 && typeof gs?.getGuildIds === "function") {
        for (const gid of gs.getGuildIds() || []) {
            const g = gs?.getGuild?.(gid);
            if (g?.id)
                guildMap.set(String(g.id), g);
        }
    }
    const out = [];
    for (const [guildId, g] of guildMap.entries()) {
        const rawList = [];
        const mutable = cs?.getMutableGuildChannelsForGuild?.(guildId);
        if (mutable && typeof mutable === "object") {
            const vals = mutable instanceof Map ? Array.from(mutable.values()) : Object.values(mutable);
            rawList.push(...vals);
        }
        else {
            const grouped = gcs?.getChannels?.(guildId);
            if (grouped && typeof grouped === "object") {
                for (const key of Object.keys(grouped)) {
                    const arr = grouped[key];
                    if (!Array.isArray(arr))
                        continue;
                    for (const item of arr) {
                        rawList.push(item?.channel ?? item);
                    }
                }
            }
        }
        const seenCh = new Map();
        for (const ch of rawList) {
            if (!ch?.id)
                continue;
            const typeNum = Number(ch.type ?? 0);
            // Keep standard text / announcement channels (0 = GUILD_TEXT, 5 = GUILD_ANNOUNCEMENT)
            if (typeNum !== 0 && typeNum !== 5)
                continue;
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
            if (aExact !== bExact)
                return aExact - bExact;
            if (a.position !== b.position)
                return a.position - b.position;
            return a.name.localeCompare(b.name);
        });
        out.push({
            id: guildId,
            name: String(g.name || `Server ${guildId}`),
            channels,
        });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
}const DEFAULT_AI = {
    enabled: true,
    global: false,
    dmMode: "off",
    groupDmMode: "off",
    serverMode: "off",
    enabledServers: [],
    enabledChannels: [],
    dmUsers: [],
    enabledGroups: [],
    enabledGroupsMention: [],
    freeWillChannels: [],
    aiName: "Chrolo",
    backstory: "You are Chrolo, an intelligent, versatile AI assistant.",
    personality: "Helpful, concise, sharp, and adaptable.",
    rules: "Keep responses accurate and readable. Do not ping @everyone.",
    bannedWords: ["age", "year old", "y/o", "birth"],
    disablePing: false,
    blockedUsers: [],
    endpoint: "https://opencode.ai/zen/v1/chat/completions",
    model: "deepseek-v4-flash-free",
    apiKey: "",
    nvidiaApiKey: "",
    fastProvider: "opencode",
    fastModel: "deepseek-v4-flash-free",
    fastApiKey: "",
    fastBaseUrl: "",
    deepProvider: "openai",
    deepModel: "",
    deepApiKey: "",
    deepBaseUrl: "",
    fastModels: [],
    deepModels: [],
    multiModelStrategy: "fallback",
    autoRoute: true,
    fallbackOnError: true,
    fallbackToFree: true,
    showModelBadge: false,
    enableContextualPrompt: true,
    enableReplyContext: true,
    enableVision: true,
    enableWebsiteTools: true,
    enableDuckDuckGo: true,
    enableBraveSearch: false,
    braveApiKey: "",
    geminiSearch: false,
    enableBatching: false,
    batchWindowSec: 4,
    maxHistory: 10,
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
    const needsScopeMigration = !plugin.storage.ai || plugin.storage.ai.dmMode === undefined;
    plugin.storage.ai = {
        ...DEFAULT_AI,
        ...(plugin.storage.ai || {}),
        ...(needsScopeMigration ? { global: false } : {}),
    };
    if (!Array.isArray(plugin.storage.ai.fastModels))
        plugin.storage.ai.fastModels = [];
    if (!Array.isArray(plugin.storage.ai.deepModels))
        plugin.storage.ai.deepModels = [];
    // Normalize legacy model-pool entries that predate the `enabled` flag so they
    // aren't silently skipped as disabled by resolveTierSpecs.
    const normalizePool = (pool) => pool
        .filter((m) => m && typeof m === "object" && m.provider && m.modelId)
        .map((m) => ({ enabled: true, apiKey: "", baseUrl: "", ...m }));
    plugin.storage.ai.fastModels = normalizePool(plugin.storage.ai.fastModels);
    plugin.storage.ai.deepModels = normalizePool(plugin.storage.ai.deepModels);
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
        startOffsetVal: 0,
        startOffsetUnit: "minute",
        endDurationVal: 0,
        endDurationUnit: "minute",
        startTimestamp: 0,
        endTimestamp: 0,
        spoofEnabled: false,
        spoofType: "none",
        platform: "",
        gameSpoofing: false,
        selectedGame: "none",
        epochGameTimestamp: 0,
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
}const IGNORED_TYPES = new Set([1, 2, 3, 4, 5, 6]);
const AI_PROVIDERS = [
    { id: "opencode", label: "OpenCode (Free)", defaultBaseUrl: "https://opencode.ai/zen/v1", defaultModel: "deepseek-v4-flash-free" },
    { id: "openai", label: "OpenAI", defaultBaseUrl: "https://api.openai.com/v1", defaultModel: "gpt-4o-mini" },
    { id: "google", label: "Google Gemini", defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta", defaultModel: "gemini-2.5-flash" },
    { id: "anthropic", label: "Anthropic", defaultBaseUrl: "https://api.anthropic.com/v1", defaultModel: "claude-sonnet-4-20250514" },
    { id: "groq", label: "Groq", defaultBaseUrl: "https://api.groq.com/openai/v1", defaultModel: "llama-3.3-70b-versatile" },
    { id: "openrouter", label: "OpenRouter", defaultBaseUrl: "https://openrouter.ai/api/v1", defaultModel: "openai/gpt-4o-mini" },
    { id: "deepseek", label: "DeepSeek", defaultBaseUrl: "https://api.deepseek.com/v1", defaultModel: "deepseek-chat" },
    { id: "xai", label: "xAI Grok", defaultBaseUrl: "https://api.x.ai/v1", defaultModel: "grok-3-mini" },
    { id: "mistral", label: "Mistral", defaultBaseUrl: "https://api.mistral.ai/v1", defaultModel: "mistral-small-latest" },
    { id: "nvidia", label: "Nvidia NIM", defaultBaseUrl: "https://integrate.api.nvidia.com/v1", defaultModel: "z-ai/glm-5.3-flash" },
    { id: "ollama", label: "Ollama / Local", defaultBaseUrl: "http://127.0.0.1:11434/v1", defaultModel: "llama3.2" },
    { id: "custom", label: "Custom URL", defaultBaseUrl: "", defaultModel: "" },
];
const PROVIDER_IDS = new Set(AI_PROVIDERS.map((p) => p.id));
function getProviderMeta(id) {
    return AI_PROVIDERS.find((p) => p.id === id) || AI_PROVIDERS[0];
}
function sanitizeApiKey(raw) {
    let key = String(raw || "").trim();
    if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
        key = key.slice(1, -1).trim();
    }
    return key.replace(/^bearer\s+/i, "").trim();
}
function resolveKeyForProvider(tier, provider, explicitKey) {
    const direct = sanitizeApiKey(explicitKey);
    if (direct)
        return direct;
    const cfg = getStorage().ai;
    if (tier === "fast" && cfg.fastProvider === provider && sanitizeApiKey(cfg.fastApiKey)) {
        return sanitizeApiKey(cfg.fastApiKey);
    }
    if (tier === "deep" && cfg.deepProvider === provider && sanitizeApiKey(cfg.deepApiKey)) {
        return sanitizeApiKey(cfg.deepApiKey);
    }
    if (cfg.fastProvider === provider && sanitizeApiKey(cfg.fastApiKey)) {
        return sanitizeApiKey(cfg.fastApiKey);
    }
    if (cfg.deepProvider === provider && sanitizeApiKey(cfg.deepApiKey)) {
        return sanitizeApiKey(cfg.deepApiKey);
    }
    if (provider === "nvidia" && sanitizeApiKey(cfg.nvidiaApiKey)) {
        return sanitizeApiKey(cfg.nvidiaApiKey);
    }
    const pools = [...(cfg.fastModels || []), ...(cfg.deepModels || [])];
    for (const item of pools) {
        if (item?.provider === provider && sanitizeApiKey(item.apiKey)) {
            return sanitizeApiKey(item.apiKey);
        }
    }
    if ((provider === "opencode" || provider === cfg.fastProvider) && sanitizeApiKey(cfg.apiKey)) {
        return sanitizeApiKey(cfg.apiKey);
    }
    return "";
}
function buildModelSpec(tier, rawProvider, rawModel, rawKey, rawBase) {
    const cfg = getStorage().ai;
    const trimmedModel = rawModel.trim();
    if (!trimmedModel && tier === "deep")
        return null;
    // Support "provider:model_id" prefix (e.g. "google:gemini-2.5-flash")
    let provider = rawProvider || "opencode";
    let modelId = trimmedModel;
    const colonIdx = trimmedModel.indexOf(":");
    if (colonIdx > 0) {
        const prefix = trimmedModel.slice(0, colonIdx).toLowerCase();
        if (PROVIDER_IDS.has(prefix)) {
            provider = prefix;
            modelId = trimmedModel.slice(colonIdx + 1).trim();
        }
    }
    const meta = getProviderMeta(provider);
    let baseUrl = rawBase.trim() || meta.defaultBaseUrl;
    if (!rawBase.trim() && tier === "fast" && provider === "opencode" && cfg.endpoint) {
        baseUrl = cfg.endpoint.replace(/\/chat\/completions\/?$/i, "");
    }
    if (!modelId)
        modelId = meta.defaultModel;
    if (!modelId)
        return null;
    return {
        tier,
        provider,
        modelId,
        apiKey: resolveKeyForProvider(tier, provider, rawKey),
        baseUrl: baseUrl.replace(/\/+$/, ""),
    };
}
const rrIndex = { fast: 0, deep: 0 };
function resolveTierSpecs(tier, rotate = false) {
    const cfg = getStorage().ai;
    const nativeProvider = tier === "fast" ? cfg.fastProvider : cfg.deepProvider;
    const nativeSpecs = [];
    const otherSpecs = [];
    const seen = new Set();
    const pushUnique = (spec) => {
        if (!spec)
            return;
        const key = `${spec.provider}|${spec.modelId}|${spec.baseUrl}|${spec.apiKey}`;
        if (!seen.has(key)) {
            seen.add(key);
            if (spec.provider === nativeProvider) {
                nativeSpecs.push(spec);
            }
            else {
                otherSpecs.push(spec);
            }
        }
    };
    const primary = buildModelSpec(tier, nativeProvider, tier === "fast" ? cfg.fastModel || cfg.model : cfg.deepModel || "", tier === "fast" ? cfg.fastApiKey : cfg.deepApiKey, tier === "fast" ? cfg.fastBaseUrl || "" : cfg.deepBaseUrl || "");
    pushUnique(primary);
    const pool = tier === "fast" ? cfg.fastModels : cfg.deepModels;
    if (Array.isArray(pool)) {
        for (const item of pool) {
            if (!item || !item.enabled)
                continue;
            pushUnique(buildModelSpec(tier, item.provider, item.modelId, item.apiKey || "", item.baseUrl || ""));
        }
    }
    if (rotate && cfg.multiModelStrategy === "round_robin" && nativeSpecs.length > 1) {
        const start = rrIndex[tier] % nativeSpecs.length;
        rrIndex[tier] = (rrIndex[tier] + 1) % nativeSpecs.length;
        return [...nativeSpecs.slice(start), ...nativeSpecs.slice(0, start), ...otherSpecs];
    }
    return [...nativeSpecs, ...otherSpecs];
}
function isChatCapableModelId(id) {
    const lower = id.toLowerCase();
    return !/(embedding|embed-|embed\b|whisper|tts|dall-e|moderation|imagen|veo-|aqa|realtime|transcribe|robotics|computer-use|rerank|guard|safety|shield|retriever|nemoretriever|ocr|parakeet|canary|riva|bge-|e5-|gliner|video-detector|nvclip|decider|ising-calibration|topic-control|content-safety|translate-)/.test(lower);
}
function pickPreferredModel(tier, modelIds) {
    if (modelIds.length === 0)
        return "";
    const fastRe = /(flash|mini|nano|haiku|8b|7b|3b|lite|instant|fast|deepseek-v4-flash|gpt-4o-mini)/i;
    const deepRe = /(pro|opus|sonnet|70b|72b|405b|r1|reasoning|deepseek-r1|gpt-4o(?!-mini)|o3|o1)/i;
    const re = tier === "fast" ? fastRe : deepRe;
    return modelIds.find((id) => re.test(id)) || modelIds[0];
}
async function discoverModels(provider, rawBaseUrl, rawApiKey) {
    const meta = getProviderMeta(provider);
    const baseUrl = (rawBaseUrl.trim() || meta.defaultBaseUrl)
        .replace(/\/chat\/completions\/?$/i, "")
        .replace(/\/+$/, "");
    const apiKey = sanitizeApiKey(rawApiKey);
    if (!baseUrl) {
        throw new Error(`Enter a Base URL for ${meta.label} first.`);
    }
    const finalize = (rawList) => {
        const unique = Array.from(new Set(rawList.filter(Boolean))).sort();
        const chatOnly = unique.filter(isChatCapableModelId);
        return chatOnly.length > 0 ? chatOnly : unique;
    };
    // 1. Google Gemini native model list
    if (provider === "google" && baseUrl.includes("generativelanguage.googleapis.com") && !baseUrl.includes("/openai")) {
        if (!apiKey)
            throw new Error("Enter your Gemini API Key first to discover models.");
        const res = await fetchWithTimeout(`${baseUrl}/models?key=${encodeURIComponent(apiKey)}`, { headers: { Accept: "application/json" } }, 8000);
        if (!res.ok) {
            const err = await res.text().catch(() => "");
            throw new Error(formatApiError("Gemini", res.status, err));
        }
        const data = await res.json();
        const models = Array.isArray(data?.models) ? data.models : [];
        return finalize(models
            .filter((m) => {
            const methods = m?.supportedGenerationMethods || [];
            return methods.length === 0 || methods.includes("generateContent");
        })
            .map((m) => String(m?.name || "").replace(/^models\//i, "")));
    }
    // 2. Anthropic native model list
    if (provider === "anthropic" && baseUrl.includes("api.anthropic.com")) {
        if (!apiKey)
            throw new Error("Enter your Anthropic API Key first to discover models.");
        const res = await fetchWithTimeout(`${baseUrl}/models`, {
            headers: {
                Accept: "application/json",
                "x-api-key": apiKey,
                "anthropic-version": "2023-06-01",
            },
        }, 8000);
        if (!res.ok) {
            const err = await res.text().catch(() => "");
            throw new Error(formatApiError("Anthropic", res.status, err));
        }
        const data = await res.json();
        const list = Array.isArray(data?.data) ? data.data : [];
        return finalize(list.map((m) => String(m?.id || "")));
    }
    // 3. OpenAI-compatible /models (with Ollama /api/tags fallback)
    const headers = { Accept: "application/json" };
    if (apiKey)
        headers.Authorization = `Bearer ${apiKey}`;
    const modelsUrl = baseUrl.endsWith("/models") ? baseUrl : `${baseUrl}/models`;
    const res = await fetchWithTimeout(modelsUrl, { headers }, 8000);
    if (res.ok) {
        const data = await res.json().catch(() => null);
        const arr = Array.isArray(data?.data)
            ? data.data
            : Array.isArray(data?.models)
                ? data.models
                : Array.isArray(data)
                    ? data
                    : [];
        const ids = finalize(arr.map((m) => String(m?.id || m?.name || m || "")));
        if (ids.length > 0)
            return ids;
    }
    // Ollama fallback (/api/tags)
    if (provider === "ollama" || baseUrl.includes(":11434")) {
        const root = baseUrl.replace(/\/v1$/i, "");
        const tagRes = await fetchWithTimeout(`${root}/api/tags`, { headers }, 5000);
        if (tagRes.ok) {
            const tagData = await tagRes.json().catch(() => null);
            const models = Array.isArray(tagData?.models) ? tagData.models : [];
            const names = finalize(models.map((m) => String(m?.name || "")));
            if (names.length > 0)
                return names;
        }
    }
    const errText = await res.text().catch(() => "");
    throw new Error(formatApiError(provider, res.status, errText || "No models returned."));
}
function classifyComplexity(content, historyLen) {
    const text = content.trim();
    if (text.startsWith("!!"))
        return "deep";
    let score = 0;
    if (text.length > 220)
        score += 2;
    if (text.length > 500)
        score += 2;
    if (/```[\s\S]+```/.test(text))
        score += 3;
    if (/\b(explain|analyze|compare|architecture|debug|refactor|prove|algorithm|optimize|step[- ]by[- ]step|why does)\b/i.test(text)) {
        score += 2;
    }
    if ((text.match(/\?/g) || []).length >= 2)
        score += 1;
    if (historyLen >= 6 && text.length > 120)
        score += 1;
    return score >= 3 ? "deep" : "fast";
}
function needsWebSearch(text) {
    return /\b(latest|today|current|news|price of|weather|score|who won|2025|2026|release date|search|look up|what happened)\b/i.test(text);
}
function extractUrls(text) {
    const matches = text.match(/https?:\/\/[^\s<>)\]]+/gi) || [];
    return Array.from(new Set(matches)).slice(0, 2);
}
function stripHtml(html) {
    return html
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/\s+/g, " ")
        .trim();
}
async function fetchWithTimeout(url, init = {}, timeoutMs = 5000) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
        return await fetch(url, controller ? { ...init, signal: controller.signal } : init);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
async function fetchWebsiteSnippets(urls) {
    const results = await Promise.all(urls.map(async (url) => {
        try {
            const res = await fetchWithTimeout(url, { headers: { Accept: "text/html,application/json,text/plain" } }, 2500);
            if (!res.ok)
                return "";
            const raw = await res.text();
            const clean = stripHtml(raw).slice(0, 3000);
            return clean ? `[URL Content: ${url}]\n${clean}` : "";
        }
        catch {
            return "";
        }
    }));
    return results.filter(Boolean).join("\n\n");
}
async function searchDuckDuckGo(query) {
    try {
        const cleanQuery = query.replace(/^!!\s*/, "").slice(0, 220);
        const [instantRes, htmlRes] = await Promise.all([
            fetchWithTimeout(`https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`, {}, 2500).catch(() => null),
            fetchWithTimeout(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`, {}, 2500).catch(() => null),
        ]);
        if (instantRes?.ok) {
            const data = await instantRes.json().catch(() => null);
            const snippets = [];
            if (data?.AbstractText)
                snippets.push(`Summary: ${data.AbstractText} (${data.AbstractURL || ""})`);
            if (Array.isArray(data?.RelatedTopics)) {
                for (const item of data.RelatedTopics.slice(0, 4)) {
                    if (item?.Text)
                        snippets.push(`- ${item.Text}`);
                }
            }
            if (snippets.length > 0) {
                return `[DuckDuckGo Search]\n${snippets.join("\n")}`;
            }
        }
        if (!htmlRes?.ok)
            return "";
        const html = await htmlRes.text();
        const matches = [...html.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)]
            .slice(0, 4)
            .map((m) => `- ${stripHtml(m[1])}`)
            .filter((s) => s.length > 4);
        return matches.length ? `[DuckDuckGo Web Results]\n${matches.join("\n")}` : "";
    }
    catch {
        return "";
    }
}
async function searchBrave(query, apiKey) {
    if (!apiKey)
        return "";
    try {
        const cleanQuery = query.replace(/^!!\s*/, "").slice(0, 220);
        const res = await fetchWithTimeout(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(cleanQuery)}&count=5`, {
            headers: {
                Accept: "application/json",
                "X-Subscription-Token": apiKey,
            },
        }, 2500);
        if (!res.ok)
            return "";
        const data = await res.json();
        const results = (data?.web?.results || [])
            .slice(0, 5)
            .map((r) => `- ${r.title}: ${r.description} (${r.url})`);
        return results.length ? `[Brave Search Results]\n${results.join("\n")}` : "";
    }
    catch {
        return "";
    }
}
async function fetchImageAsBase64(url) {
    try {
        const res = await fetch(url);
        if (!res.ok)
            return null;
        const blob = await res.blob();
        const mimeType = blob.type || "image/png";
        const dataUrl = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
        if (!dataUrl)
            return null;
        const comma = dataUrl.indexOf(",");
        return comma >= 0 ? { mimeType, data: dataUrl.slice(comma + 1) } : null;
    }
    catch {
        return null;
    }
}
function normalizeOpenAiEndpoint(rawBaseUrl) {
    const clean = rawBaseUrl.trim().replace(/\/+$/, "");
    if (!clean)
        return "";
    if (/\/chat\/completions$/i.test(clean))
        return clean;
    if (/:11434$/i.test(clean))
        return `${clean}/v1/chat/completions`;
    return `${clean}/chat/completions`;
}
function formatApiError(provider, status, rawText) {
    try {
        const parsed = JSON.parse(rawText);
        const msg = parsed?.error?.message || parsed?.message;
        if (msg)
            return `${provider} ${status}: ${String(msg).slice(0, 160)}`;
    }
    catch {
        // plain text
    }
    return `${provider} HTTP ${status}: ${rawText.slice(0, 140)}`;
}
async function invokeGemini(spec, systemPrompt, history, userPrompt, imageUrls, enableSearch) {
    if (!spec.apiKey) {
        throw new Error(`API key is required for Google Gemini (${spec.tier}).`);
    }
    const modelName = spec.modelId.replace(/^models\//i, "");
    const endpoint = `${spec.baseUrl}/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(spec.apiKey)}`;
    const contents = [];
    for (const m of history) {
        if (!m?.content)
            continue;
        const role = m.role === "assistant" ? "model" : "user";
        if (contents.length === 0 && role !== "user")
            continue;
        if (contents.length > 0 && contents[contents.length - 1].role === role) {
            contents[contents.length - 1].parts[0].text += `\n${m.content}`;
        }
        else {
            contents.push({ role, parts: [{ text: m.content }] });
        }
    }
    if (contents.length > 0 && contents[contents.length - 1].role === "user") {
        contents.pop();
    }
    const userParts = [{ text: userPrompt }];
    for (const url of imageUrls.slice(0, 3)) {
        const b64 = await fetchImageAsBase64(url);
        if (b64) {
            userParts.push({ inlineData: { mimeType: b64.mimeType, data: b64.data } });
        }
    }
    contents.push({ role: "user", parts: userParts });
    const useGrounding = enableSearch && !modelName.toLowerCase().includes("gemma");
    const disableFastThinking = spec.tier === "fast" &&
        modelName.toLowerCase().includes("flash") &&
        !modelName.toLowerCase().includes("pro");
    const buildBody = (withTools, withFastThinkingOff) => {
        const generationConfig = {
            temperature: 0.9,
            maxOutputTokens: spec.tier === "fast" ? 1024 : 4096,
        };
        if (withFastThinkingOff) {
            generationConfig.thinkingConfig = { thinkingBudget: 0 };
        }
        const body = {
            system_instruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig,
        };
        if (withTools) {
            body.tools = [{ google_search: {} }];
        }
        return body;
    };
    let res = await fetchWithTimeout(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildBody(useGrounding, disableFastThinking)),
    }, 15000);
    // Retry cleanly if grounding or thinkingConfig isn't supported by the target Gemini model
    if (!res.ok && (res.status === 400 || res.status === 429) && (useGrounding || disableFastThinking)) {
        const errText = await res.text().catch(() => "");
        if (res.status === 429 || /tool|search|grounding|thinking/i.test(errText)) {
            const nextTools = useGrounding && !(res.status === 429 || /tool|search|grounding/i.test(errText));
            const nextThinkOff = disableFastThinking && !/thinking/i.test(errText);
            res = await fetchWithTimeout(endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(buildBody(nextTools, nextThinkOff)),
            }, 15000);
        }
        else {
            throw new Error(formatApiError("Gemini", res.status, errText));
        }
    }
    if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(formatApiError("Gemini", res.status, err));
    }
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    return parts.map((p) => p.text || "").join("").trim();
}
async function invokeAnthropic(spec, systemPrompt, history, userPrompt, imageUrls) {
    if (!spec.apiKey) {
        throw new Error(`API key is required for Anthropic (${spec.tier}).`);
    }
    const endpoint = spec.baseUrl.endsWith("/messages") ? spec.baseUrl : `${spec.baseUrl}/messages`;
    const messages = history.map((m) => ({
        role: m.role,
        content: m.content,
    }));
    const userContent = [{ type: "text", text: userPrompt }];
    for (const url of imageUrls.slice(0, 3)) {
        const b64 = await fetchImageAsBase64(url);
        if (b64) {
            userContent.push({
                type: "image",
                source: { type: "base64", media_type: b64.mimeType, data: b64.data },
            });
        }
    }
    messages.push({ role: "user", content: userContent });
    const res = await fetchWithTimeout(endpoint, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-api-key": spec.apiKey,
            "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
            model: spec.modelId,
            max_tokens: spec.tier === "fast" ? 1024 : 4096,
            system: systemPrompt,
            messages,
        }),
    }, 15000);
    if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(formatApiError("Anthropic", res.status, err));
    }
    const data = await res.json();
    const blocks = Array.isArray(data?.content) ? data.content : [];
    return blocks
        .filter((b) => b?.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
}
async function invokeOpenAiCompat(spec, systemPrompt, history, userPrompt, imageUrls) {
    const endpoint = normalizeOpenAiEndpoint(spec.baseUrl);
    if (!endpoint) {
        throw new Error(`Base URL is missing for provider "${spec.provider}".`);
    }
    const userMsgContent = imageUrls.length > 0
        ? [
            { type: "text", text: userPrompt },
            ...imageUrls.slice(0, 3).map((url) => ({ type: "image_url", image_url: { url } })),
        ]
        : userPrompt;
    const messages = [
        { role: "system", content: systemPrompt },
        ...history,
        { role: "user", content: userMsgContent },
    ];
    const headers = {
        Accept: "application/json",
        "Content-Type": "application/json",
    };
    if (spec.apiKey) {
        headers.Authorization = `Bearer ${spec.apiKey}`;
    }
    const res = await fetchWithTimeout(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
            model: spec.modelId,
            messages,
            temperature: 0.9,
            max_tokens: spec.tier === "fast" ? 1024 : 4096,
        }),
    }, 15000);
    if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(formatApiError(spec.provider, res.status, err));
    }
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content || "";
    return raw.replace(/<think>[\s\S]*?(?:<\/think>|$)\s*/gi, "").trim();
}
async function callSpec(spec, systemPrompt, history, userPrompt, imageUrls, geminiSearch) {
    if (spec.provider === "google" && spec.baseUrl.includes("generativelanguage.googleapis.com") && !spec.baseUrl.includes("/openai")) {
        return invokeGemini(spec, systemPrompt, history, userPrompt, imageUrls, geminiSearch);
    }
    if (spec.provider === "anthropic" && spec.baseUrl.includes("api.anthropic.com")) {
        return invokeAnthropic(spec, systemPrompt, history, userPrompt, imageUrls);
    }
    return invokeOpenAiCompat(spec, systemPrompt, history, userPrompt, imageUrls);
}
async function generateAiReplyDetailed(userId, rawPrompt, options = {}) {
    const cfg = getStorage().ai;
    const history = cfg.history?.[userId] ?? [];
    const fastSpecs = resolveTierSpecs("fast", true);
    const deepSpecs = resolveTierSpecs("deep", true);
    if (fastSpecs.length === 0 && deepSpecs.length === 0) {
        throw new Error("No AI model configured.");
    }
    let chosenTier = "fast";
    if (options.tierOverride) {
        chosenTier = options.tierOverride;
    }
    else if (deepSpecs.length > 0 &&
        (options.forceDeep ||
            rawPrompt.trim().startsWith("!!") ||
            (cfg.autoRoute && classifyComplexity(rawPrompt, history.length) === "deep"))) {
        chosenTier = "deep";
    }
    if (chosenTier === "deep" && deepSpecs.length === 0)
        chosenTier = "fast";
    if (chosenTier === "fast" && fastSpecs.length === 0)
        chosenTier = "deep";
    const primaryQueue = chosenTier === "deep" ? deepSpecs : fastSpecs;
    const secondaryQueue = chosenTier === "deep" ? fastSpecs : deepSpecs;
    const cleanPrompt = rawPrompt.trim().replace(/^!!\s*/, "");
    // Gather tool & context enrichments concurrently
    const extraContext = [];
    if (options.replyContext) {
        extraContext.push(options.replyContext);
    }
    const urls = cfg.enableWebsiteTools ? extractUrls(cleanPrompt) : [];
    const shouldSearch = Boolean(options.forceWebSearch) ||
        (needsWebSearch(cleanPrompt) && (cfg.enableBraveSearch || cfg.enableDuckDuckGo));
    const [siteText, searchText] = await Promise.all([
        urls.length > 0 ? fetchWebsiteSnippets(urls) : Promise.resolve(""),
        shouldSearch
            ? cfg.enableBraveSearch && cfg.braveApiKey
                ? searchBrave(cleanPrompt, cfg.braveApiKey)
                : cfg.enableDuckDuckGo
                    ? searchDuckDuckGo(cleanPrompt)
                    : Promise.resolve("")
            : Promise.resolve(""),
    ]);
    if (siteText)
        extraContext.push(siteText);
    if (searchText)
        extraContext.push(searchText);
    const systemLines = [
        `Name: ${cfg.aiName}`,
        `Backstory: ${cfg.backstory}`,
        `Personality: ${cfg.personality}`,
        `Rules: ${cfg.rules}`,
    ];
    if (cfg.enableContextualPrompt) {
        systemLines.push(`Current Time: ${new Date().toLocaleString()}`, options.senderName ? `Talking to: ${options.senderName}` : "", options.locationLabel ? `Location: ${options.locationLabel}` : "");
    }
    const systemPrompt = systemLines.filter(Boolean).join("\n");
    const finalUserPrompt = extraContext.length > 0 ? `${extraContext.join("\n\n")}\n\n[User Message]\n${cleanPrompt}` : cleanPrompt;
    const imageUrls = cfg.enableVision ? options.imageUrls || [] : [];
    let text = "";
    let usedSpec = primaryQueue[0];
    let usedFallback = false;
    let firstError = null;
    let lastError = null;
    let succeeded = false;
    for (let i = 0; i < primaryQueue.length; i++) {
        const candidate = primaryQueue[i];
        try {
            text = await callSpec(candidate, systemPrompt, history, finalUserPrompt, imageUrls, cfg.geminiSearch);
            usedSpec = candidate;
            usedFallback = i > 0;
            succeeded = true;
            break;
        }
        catch (err) {
            if (isModelGoneError(err))
                disableDeadModel(candidate);
            if (!firstError)
                firstError = err;
            lastError = err;
        }
    }
    if (!succeeded && cfg.fallbackOnError && secondaryQueue.length > 0) {
        for (const candidate of secondaryQueue) {
            try {
                text = await callSpec(candidate, systemPrompt, history, finalUserPrompt, imageUrls, cfg.geminiSearch);
                usedSpec = candidate;
                usedFallback = true;
                succeeded = true;
                break;
            }
            catch (err) {
                if (isModelGoneError(err))
                    disableDeadModel(candidate);
                if (!firstError)
                    firstError = err;
                lastError = err;
            }
        }
    }
    if (!succeeded && cfg.fallbackToFree && primaryQueue[0]?.provider !== "opencode") {
        const freeSpec = {
            tier: chosenTier,
            provider: "opencode",
            modelId: "deepseek-v4-flash-free",
            apiKey: "",
            baseUrl: "https://opencode.ai/zen/v1",
        };
        try {
            text = await callSpec(freeSpec, systemPrompt, history, finalUserPrompt, [], false);
            usedSpec = freeSpec;
            usedFallback = true;
            succeeded = true;
            toasts.showToast(`Primary AI failed (${String((firstError || lastError)?.message || "").slice(0, 45)}), used free fallback`);
        }
        catch {
            throw firstError || lastError;
        }
    }
    if (!succeeded) {
        throw firstError || lastError || new Error("All AI models failed.");
    }
    if (!text)
        text = "what you mean?";
    if (!cfg.history || typeof cfg.history !== "object")
        cfg.history = {};
    const limit = Math.max(2, Math.min(30, cfg.maxHistory || 10));
    const nextHistory = [
        ...history,
        { role: "user", content: cleanPrompt },
        { role: "assistant", content: text },
    ];
    cfg.history[userId] = nextHistory.slice(-limit);
    return {
        text,
        tier: usedSpec.tier,
        modelLabel: `${usedSpec.provider}:${usedSpec.modelId}`,
        usedFallback,
    };
}
async function generateAiReply(userId, prompt, options = {}) {
    const res = await generateAiReplyDetailed(userId, prompt, options);
    const cfg = getStorage().ai;
    if (cfg.showModelBadge) {
        return `${res.text}\n-# [${res.tier}${res.usedFallback ? " fallback" : ""}: ${res.modelLabel}]`;
    }
    return res.text;
}
async function testModelEntry(tier, entry) {
    const start = Date.now();
    const spec = buildModelSpec(tier, entry.provider, entry.modelId, entry.apiKey || "", entry.baseUrl || "");
    if (!spec) {
        throw new Error(`Invalid ${tier} model entry.`);
    }
    const reply = await callSpec(spec, "Reply briefly with 'OK' and your model name.", [], "Say OK to confirm connection.", [], false);
    const ms = Date.now() - start;
    return `${spec.provider}:${spec.modelId} (${ms}ms): ${(reply || "OK").slice(0, 120)}`;
}
function disableDeadModel(spec) {
    const cfg = getStorage().ai;
    const pool = spec.tier === "fast" ? cfg.fastModels : cfg.deepModels;
    if (Array.isArray(pool)) {
        for (const item of pool) {
            if (item.provider === spec.provider && item.modelId === spec.modelId) {
                item.enabled = false;
            }
        }
    }
}
function isModelGoneError(err) {
    const msg = String(err?.message || err || "");
    return /\b(410|404)\b|end of life|deprecated|does not exist|not found/i.test(msg);
}
async function testAiTier(tier) {
    const cfg = getStorage().ai;
    const nativeProvider = tier === "fast" ? cfg.fastProvider : cfg.deepProvider;
    const tierSpecs = resolveTierSpecs(tier, false);
    const nativeSpecs = tierSpecs.filter((s) => s.provider === nativeProvider);
    const otherTierPoolSpecs = tierSpecs.filter((s) => s.provider !== nativeProvider);
    // Build ordered fallback queue: other providers in same tier -> other tier (when fallbackOnError) -> free OpenCode
    const fallbackSpecs = [...otherTierPoolSpecs];
    const seen = new Set(tierSpecs.map((s) => `${s.provider}|${s.modelId}|${s.baseUrl}|${s.apiKey}`));
    const pushFallback = (spec) => {
        const key = `${spec.provider}|${spec.modelId}|${spec.baseUrl}|${spec.apiKey}`;
        if (!seen.has(key)) {
            seen.add(key);
            fallbackSpecs.push(spec);
        }
    };
    if (cfg.fallbackOnError) {
        const otherTier = tier === "fast" ? "deep" : "fast";
        for (const s of resolveTierSpecs(otherTier, false)) {
            pushFallback(s);
        }
    }
    if (cfg.fallbackToFree) {
        pushFallback({
            tier,
            provider: "opencode",
            modelId: "deepseek-v4-flash-free",
            apiKey: "",
            baseUrl: "https://opencode.ai/zen/v1",
        });
    }
    if (nativeSpecs.length === 0 && fallbackSpecs.length === 0) {
        throw new Error(tier === "deep"
            ? "Deep Model ID is empty. Pick a Deep provider, discover models, or add one to the Deep pool."
            : "Fast Model ID is empty. Pick a Fast provider or enter a Fast Model ID.");
    }
    const nativeErrors = [];
    const skippedDead = [];
    // 1. Test all native-provider models first
    for (const spec of nativeSpecs) {
        const start = Date.now();
        try {
            const reply = await callSpec(spec, "Reply briefly with 'OK' and your model name.", [], "Say OK to confirm connection.", [], false);
            const ms = Date.now() - start;
            if (skippedDead.length > 0) {
                if (tier === "fast" && skippedDead.includes(cfg.fastModel)) {
                    cfg.fastModel = spec.modelId;
                    cfg.fastBaseUrl = spec.baseUrl;
                }
                else if (tier === "deep" && skippedDead.includes(cfg.deepModel)) {
                    cfg.deepModel = spec.modelId;
                    cfg.deepBaseUrl = spec.baseUrl;
                }
            }
            const note = skippedDead.length > 0 ? ` (skipped ${skippedDead.length} dead/EOL)` : "";
            return `${spec.provider}:${spec.modelId} (${ms}ms)${note}: ${(reply || "OK").slice(0, 110)}`;
        }
        catch (err) {
            const errMsg = String(err?.message || err);
            nativeErrors.push(`${spec.provider}:${spec.modelId} → ${errMsg}`);
            if (isModelGoneError(err)) {
                skippedDead.push(spec.modelId);
                disableDeadModel(spec);
            }
        }
    }
    // 2. Native failed -> fall back to other pool models / other tier / free OpenCode
    const fallbackErrors = [];
    for (const spec of fallbackSpecs) {
        const start = Date.now();
        try {
            const reply = await callSpec(spec, "Reply briefly with 'OK' and your model name.", [], "Say OK to confirm connection.", [], false);
            const ms = Date.now() - start;
            const nativeSummary = nativeErrors.length > 0 ? `Native failed:\n• ${nativeErrors.slice(0, 2).join("\n• ")}\n` : "";
            return `${nativeSummary}Fallback OK → ${spec.provider}:${spec.modelId} (${ms}ms): ${(reply || "OK").slice(0, 100)}`;
        }
        catch (err) {
            const errMsg = String(err?.message || err);
            fallbackErrors.push(`${spec.provider}:${spec.modelId} → ${errMsg}`);
            if (isModelGoneError(err)) {
                disableDeadModel(spec);
            }
        }
    }
    const lines = [];
    if (nativeErrors.length > 0)
        lines.push(nativeErrors[0]);
    if (fallbackErrors.length > 0 && fallbackErrors[0] !== nativeErrors[0]) {
        lines.push(`Fallback: ${fallbackErrors[0]}`);
    }
    throw new Error(lines.join(" | ") || `All ${tier} models failed.`);
}
function extractImageGenerationPrompt(rawText) {
    let text = String(rawText || "")
        .replace(/<@!?\d+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    if (!text || text.startsWith("!!"))
        return null;
    // Strip common conversational prefixes (no command prefix needed)
    text = text
        .replace(/^(?:(?:hey|hi|yo|ok|okay|bro|chrolo)[,:\s]+)+/i, "")
        .replace(/^(?:(?:please|plz|can\s+you|could\s+you|would\s+you|will\s+you|i\s+want\s+you\s+to|try\s+to)\s+)+/i, "")
        .trim();
    let match = text.match(/^(?:create|generate|make|draw|paint|render|design|sketch|produce|show\s+me)\s+(?:me\s+)?(?:an?\s+|some\s+)?(?:image|picture|pic|photo|photograph|artwork|art|illustration|wallpaper|logo|avatar|drawing|portrait|scene)\s*(?:of|for|about|showing|depicting|with|featuring|where)?\s*[:\-]?\s*(.+)$/i);
    if (!match) {
        match = text.match(/^(?:image|picture|pic|artwork)\s+(?:of|for)\s*[:\-]?\s*(.+)$/i);
    }
    if (!match) {
        const imagineMatch = text.match(/^(?:imagine|visualize|envision)\s+(?:me\s+)?(.+)$/i);
        if (imagineMatch) {
            const candidate = imagineMatch[1].trim();
            // Skip non-visual rhetorical uses like "imagine if...", "imagine that...", "imagine how..."
            if (!/^(?:if|that|how|what|why|when|where|whether|someone|nobody|everyone|not|having|being|living|going|doing|saying|thinking)\b/i.test(candidate)) {
                match = imagineMatch;
            }
        }
    }
    if (!match) {
        const drawMatch = text.match(/^(?:draw|sketch|paint)\s+(?:me\s+)?(.+)$/i);
        if (drawMatch && !/^(?:a\s+)?(?:conclusion|attention|card|line\s+between|comparisons?)\b/i.test(drawMatch[1].trim())) {
            match = drawMatch;
        }
    }
    if (!match)
        return null;
    const prompt = match[1]
        .replace(/\s+(?:please|plz|for\s+me|in\s+chat|right\s+now|rn)[.!?]*$/i, "")
        .replace(/^[:"'\s]+|[:"'\s]+$/g, "")
        .trim();
    return prompt.length >= 2 ? prompt : null;
}
async function resolveContextualImagePrompt(userId, extractedPrompt, replyContext) {
    const cfg = getStorage().ai;
    const history = cfg.history?.[userId] ?? [];
    const needsContext = Boolean(replyContext) ||
        /\b(this|that|it|them|him|her|above|previous|context|same|what\s+we)\b/i.test(extractedPrompt) ||
        extractedPrompt.split(/\s+/).length <= 2;
    if (!needsContext || (!replyContext && history.length === 0)) {
        return extractedPrompt;
    }
    const specs = resolveTierSpecs("fast", false);
    const spec = specs[0] || {
        tier: "fast",
        provider: "opencode",
        modelId: "deepseek-v4-flash-free",
        apiKey: "",
        baseUrl: "https://opencode.ai/zen/v1",
    };
    try {
        const sys = "Rewrite the user's image request into ONE vivid, self-contained image generation prompt using the quoted/recent conversation context. Output ONLY the prompt text (under 300 chars), with no quotes or explanation.";
        const ctxPrompt = replyContext ? `${replyContext}\n\nImage request: ${extractedPrompt}` : `Image request: ${extractedPrompt}`;
        const refined = await callSpec(spec, sys, history.slice(-6), ctxPrompt, [], false);
        const clean = refined.replace(/^["'`]+|["'`]+$/g, "").trim();
        if (clean.length >= 4 && clean.length <= 450) {
            return clean;
        }
    }
    catch {
        // Fallback to combining reply quote context cleanly
    }
    if (replyContext) {
        const quoted = replyContext.replace(/^\[Replying to [^:]+:\s*"?|"?\]$/g, "").trim();
        if (quoted)
            return `${extractedPrompt} (${quoted.slice(0, 180)})`;
    }
    return extractedPrompt;
}
async function generateNvidiaImage(prompt, channelId, replyMessageId) {
    const cleanPrompt = prompt.trim();
    const cleanChannelId = channelId.trim();
    if (!cleanPrompt)
        throw new Error("Enter an image prompt first.");
    if (!cleanChannelId)
        throw new Error("Select or enter a target Channel ID first.");
    const apiKey = resolveKeyForProvider("fast", "nvidia", getStorage().ai.nvidiaApiKey);
    let nvidiaError = null;
    // 1. Try Nvidia SD3 Medium when an Nvidia key is available
    if (apiKey) {
        try {
            const res = await fetchWithTimeout("https://ai.api.nvidia.com/v1/genai/stabilityai/stable-diffusion-3-medium", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    Accept: "application/json",
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    prompt: cleanPrompt,
                    cfg_scale: 5,
                    aspect_ratio: "16:9",
                    seed: 0,
                    steps: 40,
                    negative_prompt: "blurry, low quality, distorted, bad anatomy",
                }),
            }, 25000);
            if (!res.ok) {
                const err = await res.text().catch(() => "");
                throw new Error(`Nvidia API ${res.status}: ${err.slice(0, 120)}`);
            }
            const body = await res.json();
            if (!body?.image) {
                throw new Error("No image returned from Nvidia API.");
            }
            await sendChannelImage(cleanChannelId, {
                content: `Prompt: \`${cleanPrompt}\``,
                filename: "generated.png",
                mimeType: "image/png",
                base64: String(body.image),
                replyMessageId,
            });
            return;
        }
        catch (err) {
            nvidiaError = String(err?.message || err);
            _vendetta.logger.warn("Nvidia SD3 failed, trying free image fallback:", nvidiaError);
        }
    }
    // 2. Free image generation fallback (works with or without an Nvidia key)
    const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=1024&height=576&nologo=true`;
    let bytes;
    let mimeType = "image/jpeg";
    try {
        const imgRes = await fetchWithTimeout(imageUrl, {}, 25000);
        if (!imgRes.ok) {
            throw new Error(`Image service HTTP ${imgRes.status}`);
        }
        const ct = imgRes.headers?.get?.("content-type");
        if (ct && ct.startsWith("image/")) {
            mimeType = ct.split(";")[0].trim();
        }
        if (typeof imgRes.arrayBuffer === "function") {
            const buf = await imgRes.arrayBuffer();
            if (buf && buf.byteLength > 0) {
                bytes = new Uint8Array(buf);
            }
        }
    }
    catch (fallbackErr) {
        if (nvidiaError) {
            throw new Error(`${nvidiaError} | Fallback failed: ${fallbackErr?.message || fallbackErr}`);
        }
        // Still allow direct URL embed fallback if image bytes fetch timed out
        _vendetta.logger.warn("Pollinations fetch failed, using direct URL fallback:", fallbackErr);
    }
    const ext = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : "jpg";
    await sendChannelImage(cleanChannelId, {
        content: `Prompt: \`${cleanPrompt}\``,
        filename: `generated.${ext}`,
        mimeType,
        bytes,
        sourceUrl: imageUrl,
        replyMessageId,
    });
}
async function sendAiPromptToChannel(prompt, channelId) {
    const cleanPrompt = prompt.trim();
    const cleanChannelId = channelId.trim();
    if (!cleanPrompt)
        throw new Error("Enter a prompt/message first.");
    if (!cleanChannelId)
        throw new Error("Select or enter a target Channel ID first.");
    const ch = getChannelStore()?.getChannel?.(cleanChannelId);
    const guildName = ch?.guild_id ? getGuildStore()?.getGuild?.(ch.guild_id)?.name : undefined;
    const locationLabel = guildName
        ? `${guildName} / #${ch?.name || cleanChannelId}`
        : ch?.name
            ? `#${ch.name}`
            : cleanChannelId;
    await sendTyping(cleanChannelId);
    const reply = await generateAiReply(`channel:${cleanChannelId}`, cleanPrompt, {
        locationLabel,
    });
    const chunks = splitMessageChunks(reply);
    for (const chunk of chunks) {
        await sendChannelMessage(cleanChannelId, chunk);
    }
    return reply;
}
function splitMessageChunks(text, maxLen = 1950) {
    if (text.length <= maxLen)
        return [text];
    const chunks = [];
    let rest = text;
    while (rest.length > maxLen) {
        let cut = rest.lastIndexOf("\n", maxLen);
        if (cut < maxLen * 0.4)
            cut = rest.lastIndexOf(" ", maxLen);
        if (cut < 1)
            cut = maxLen;
        chunks.push(rest.slice(0, cut));
        rest = rest.slice(cut).trimStart();
    }
    if (rest)
        chunks.push(rest);
    return chunks;
}
// Message batching buffer per channel+author
const pendingBatches = new Map();
async function processAiDispatch(message, channel, combinedText, imageUrls) {
    const cfg = getStorage().ai;
    const channelId = message.channel_id;
    const authorId = message.author.id;
    const guildId = message.guild_id ?? channel?.guild_id;
    const guildName = guildId ? getGuildStore()?.getGuild?.(guildId)?.name : undefined;
    let replyContext;
    if (cfg.enableReplyContext && message.referenced_message) {
        const ref = message.referenced_message;
        const refAuthor = ref.author?.global_name || ref.author?.username || "someone";
        if (ref.content) {
            replyContext = `[Replying to @${refAuthor}: "${String(ref.content).slice(0, 600)}"]`;
        }
    }
    void sendTyping(channelId);
    const typingKeepalive = setInterval(() => {
        void sendTyping(channelId);
    }, 7000);
    try {
        const imageReq = extractImageGenerationPrompt(combinedText);
        if (imageReq) {
            const finalPrompt = await resolveContextualImagePrompt(authorId, imageReq, replyContext);
            await generateNvidiaImage(finalPrompt, channelId, !cfg.disablePing ? message.id : undefined);
            if (!cfg.history || typeof cfg.history !== "object")
                cfg.history = {};
            const limit = Math.max(2, Math.min(30, cfg.maxHistory || 10));
            const prev = cfg.history[authorId] ?? [];
            cfg.history[authorId] = [
                ...prev,
                { role: "user", content: combinedText.trim() },
                { role: "assistant", content: `[Generated image: ${finalPrompt}]` },
            ].slice(-limit);
            return;
        }
        const reply = await generateAiReply(authorId, combinedText, {
            imageUrls,
            replyContext,
            senderName: message.author?.global_name || message.author?.username,
            locationLabel: guildName ? `${guildName} / #${channel?.name || channelId}` : "DM",
        });
        const chunks = splitMessageChunks(reply);
        for (let i = 0; i < chunks.length; i++) {
            await sendChannelMessage(channelId, chunks[i], i === 0 && !cfg.disablePing ? message.id : undefined);
        }
    }
    catch (err) {
        _vendetta.logger.error("AI dispatch/send error:", err);
        toasts.showToast(`AI reply error: ${String(err?.message || err).slice(0, 90)}`);
    }
    finally {
        clearInterval(typingKeepalive);
    }
}
function matchesBannedWord(text, word) {
    const clean = word.trim();
    if (!clean)
        return false;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (/^[a-z0-9]/i.test(clean) && /[a-z0-9]$/i.test(clean)) {
        return new RegExp(`\\b${escaped}\\b`, "i").test(text);
    }
    return text.toLowerCase().includes(clean.toLowerCase());
}
async function handleAiMessage(message, channel) {
    const cfg = getStorage().ai;
    if (cfg.enabled === false)
        return;
    const selfId = getCurrentUserId();
    if (!selfId || !message?.author || message.author.bot || message.author.id === selfId)
        return;
    if (IGNORED_TYPES.has(message.type))
        return;
    const imageUrls = Array.isArray(message.attachments)
        ? message.attachments
            .filter((a) => typeof a?.url === "string" && (a.content_type?.startsWith("image/") || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(a.url)))
            .map((a) => a.url)
        : [];
    const content = (message.content || "").trim();
    if (!content && imageUrls.length === 0)
        return;
    const authorId = message.author.id;
    const channelId = message.channel_id;
    const guildId = message.guild_id ?? channel?.guild_id;
    if (cfg.blockedUsers.includes(authorId))
        return;
    if (content && cfg.bannedWords.some((w) => matchesBannedWord(content, w)))
        return;
    const isMentioned = (Array.isArray(message.mentions) && message.mentions.some((u) => u?.id === selfId)) ||
        message.referenced_message?.author?.id === selfId ||
        content.includes(`<@${selfId}>`) ||
        content.includes(`<@!${selfId}>`);
    const isGroupDm = !guildId && channel?.type === 3;
    const isDm = !guildId && !isGroupDm;
    let shouldReply = false;
    if (cfg.freeWillChannels.includes(channelId)) {
        shouldReply = true;
    }
    else if (isDm) {
        if (cfg.dmMode === "all")
            shouldReply = true;
        else if (cfg.dmMode === "selected" && cfg.dmUsers.includes(authorId))
            shouldReply = true;
        else if (cfg.dmMode === "off" && cfg.global)
            shouldReply = true;
    }
    else if (isGroupDm) {
        if (cfg.groupDmMode === "all")
            shouldReply = true;
        else if (cfg.groupDmMode === "mention" && isMentioned)
            shouldReply = true;
        else if (cfg.enabledGroups.includes(channelId))
            shouldReply = true;
        else if (cfg.enabledGroupsMention.includes(channelId) && isMentioned)
            shouldReply = true;
    }
    else if (guildId) {
        if (cfg.serverMode === "all")
            shouldReply = true;
        else if (cfg.serverMode === "mention" && isMentioned)
            shouldReply = true;
        else if (cfg.serverMode === "selected") {
            if ((cfg.enabledServers.includes(guildId) || cfg.enabledChannels.includes(channelId)) && isMentioned) {
                shouldReply = true;
            }
        }
    }
    if (!shouldReply)
        return;
    const promptText = content || "Describe this image.";
    if (!cfg.enableBatching) {
        await processAiDispatch(message, channel, promptText, imageUrls);
        return;
    }
    const batchKey = `${channelId}:${authorId}`;
    const existing = pendingBatches.get(batchKey);
    if (existing) {
        clearTimeout(existing.timer);
        existing.texts.push(promptText);
        existing.images.push(...imageUrls);
        existing.lastMessage = message;
        existing.channel = channel;
    }
    const entry = existing || {
        timer: null,
        texts: [promptText],
        images: [...imageUrls],
        lastMessage: message,
        channel,
    };
    const windowMs = Math.max(1, Math.min(15, cfg.batchWindowSec || 4)) * 1000;
    entry.timer = setTimeout(() => {
        pendingBatches.delete(batchKey);
        void processAiDispatch(entry.lastMessage, entry.channel, entry.texts.join("\n"), entry.images);
    }, windowMs);
    pendingBatches.set(batchKey, entry);
}
function clearAiBatches() {
    for (const batch of pendingBatches.values()) {
        clearTimeout(batch.timer);
    }
    pendingBatches.clear();
}const RPC_SOCKET_ID = "ChroloRPC";
const ACTIVITY_TYPES = [
    { value: 0, label: "Playing" },
    { value: 1, label: "Streaming" },
    { value: 2, label: "Listening" },
    { value: 3, label: "Watching" },
    { value: 5, label: "Competing" },
];
const SPOOF_APPS = {
    playstation: {
        appId: "1008890872156405890",
        name: "PlayStation 5",
        platform: "ps5",
        icon: "https://upload.wikimedia.org/wikipedia/commons/thumb/4/4e/Playstation_logo_colour.svg/240px-Playstation_logo_colour.svg.png",
    },
    crunchyroll: {
        appId: "981509069309354054",
        name: "Crunchyroll",
        icon: "https://upload.wikimedia.org/wikipedia/commons/thumb/0/08/Crunchyroll_Logo.png/240px-Crunchyroll_Logo.png",
    },
};
const PLATFORM_TAGS = [
    { value: "", label: "None" },
    { value: "ps5", label: "PS5" },
    { value: "ps4", label: "PS4" },
    { value: "xbox", label: "Xbox" },
    { value: "desktop", label: "Desktop" },
    { value: "embedded", label: "Embedded" },
];
const SPOOF_GAMES = {
    minecraft: {
        appId: "1402418491272986635",
        name: "Minecraft",
        img: "https://cdn.discordapp.com/app-icons/1402418491272986635/166fbad351ecdd02d11a3b464748f66b.png?size=240&keep_aspect_ratio=false",
        platform: "ps5",
    },
    genshin: {
        appId: "762434991303950386",
        name: "Genshin Impact",
        img: "https://cdn.discordapp.com/app-icons/762434991303950386/eb0e25b739e4fa38c1671a3d1edcd1e0.png?size=240&keep_aspect_ratio=false",
        platform: "ps5",
    },
    wuthering_waves: {
        appId: "1247227126416146462",
        name: "Wuthering Waves",
        img: "https://cdn.discordapp.com/app-icons/1247227126416146462/c7bb04bdddaa82cf045b02df7168365e.png?size=240&keep_aspect_ratio=false",
        platform: "ps5",
    },
    forza_horizon_5: {
        appId: "905961880789590076",
        name: "Forza Horizon 5",
        img: "https://cdn.discordapp.com/app-icons/905961880789590076/229e83c3817d45ecabdaa2f343eadd34.png?size=240&keep_aspect_ratio=false",
        platform: "ps5",
    },
    arknights_endfield: {
        appId: "1461154307171811401",
        name: "Arknights:Endfield",
        img: "https://cdn.discordapp.com/app-icons/1461154307171811401/a1c43f46f274856e6fb9edc8afda149d.png?size=240&keep_aspect_ratio=false",
        platform: "ps5",
    },
    valorant: {
        appId: "700136079562375258",
        name: "Valorant",
        img: "https://cdn.discordapp.com/app-icons/700136079562375258/e55fc8259df1548328f977d302779ab7.png?size=240&keep_aspect_ratio=false",
        platform: "ps5",
    },
    gta5: {
        appId: "1402418714716143646",
        name: "GTA5",
        img: "https://cdn.discordapp.com/app-icons/1402418714716143646/b77111108195cd5e4dd2011dd39bf67d.png?size=240&keep_aspect_ratio=false",
        platform: "ps5",
    },
    vrchat: {
        appId: "398632010442211348",
        name: "VRChat",
        img: "https://cdn.discordapp.com/app-icons/398632010442211348/5881acfa9405ee69158591ec1a791c74.png?size=240&keep_aspect_ratio=false",
        platform: "ps5",
    },
    cs2: {
        appId: "1158877933042143272",
        name: "Counter-Strike 2",
        img: "https://cdn.discordapp.com/app-icons/1158877933042143272/558f5a26ecb3b17c3dea3d15c1df537a.png?size=80&keep_aspect_ratio=false",
        platform: "ps5",
    },
};
let rpcTimer = null;
const assetCache = new Map();
let _assetModule;
function unitToMs$1(val, unit) {
    if (!val || val <= 0 || isNaN(val))
        return 0;
    switch (unit) {
        case "hour":
            return val * 60 * 60 * 1000;
        case "day":
            return val * 24 * 60 * 60 * 1000;
        case "minute":
        default:
            return val * 60 * 1000;
    }
}
async function resolveAssetKey(appId, raw) {
    const val = raw?.trim();
    if (!val)
        return undefined;
    if (!val.startsWith("http://") && !val.startsWith("https://"))
        return val;
    const cacheKey = `${appId}:${val}`;
    const cached = assetCache.get(cacheKey);
    if (cached)
        return cached;
    try {
        _assetModule ?? (_assetModule = metro.findByProps("fetchAssetIds"));
        if (_assetModule?.fetchAssetIds) {
            const res = await _assetModule.fetchAssetIds(appId, [val]);
            const resolved = Array.isArray(res) ? res[0] : undefined;
            if (resolved) {
                assetCache.set(cacheKey, resolved);
                return resolved;
            }
        }
    }
    catch {
        // fallback to raw URL
    }
    return val;
}
async function buildActivityPayload() {
    const { rpc } = getStorage();
    if (!rpc.enabled)
        return null;
    if (rpc.gameSpoofing && rpc.selectedGame && SPOOF_GAMES[rpc.selectedGame]) {
        const game = SPOOF_GAMES[rpc.selectedGame];
        if (!rpc.epochGameTimestamp)
            rpc.epochGameTimestamp = Date.now();
        const resolvedImg = await resolveAssetKey(game.appId, game.img);
        return {
            application_id: game.appId,
            name: game.name,
            type: 0,
            platform: rpc.platform || game.platform,
            timestamps: { start: rpc.epochGameTimestamp },
            assets: {
                large_image: resolvedImg || game.img,
                large_text: game.name,
            },
        };
    }
    let appId = rpc.applicationId?.trim() || getCurrentUserId() || "0";
    let platform = rpc.platform?.trim() || "";
    if (rpc.spoofEnabled && rpc.spoofType !== "none") {
        const spoofCfg = SPOOF_APPS[rpc.spoofType];
        if (spoofCfg) {
            appId = spoofCfg.appId;
            if (spoofCfg.platform && !platform) {
                platform = spoofCfg.platform;
            }
        }
    }
    const activity = {
        application_id: appId,
        name: rpc.name?.trim() || "Chrolo",
        type: typeof rpc.type === "number" ? rpc.type : 0,
    };
    if (platform) {
        activity.platform = platform;
    }
    if (activity.type === 1) {
        activity.url = "https://twitch.tv/discord";
    }
    if (rpc.details?.trim())
        activity.details = rpc.details.trim();
    if (rpc.state?.trim())
        activity.state = rpc.state.trim();
    const startOffsetMs = unitToMs$1(Number(rpc.startOffsetVal), rpc.startOffsetUnit);
    const endDurationMs = unitToMs$1(Number(rpc.endDurationVal), rpc.endDurationUnit);
    if (rpc.enableProgressBar && endDurationMs > 0) {
        const start = rpc.startTimestamp > 0 ? rpc.startTimestamp : Date.now() - startOffsetMs;
        activity.timestamps = {
            start,
            end: rpc.endTimestamp > 0 ? rpc.endTimestamp : start + endDurationMs,
        };
    }
    else if (rpc.startTimestamp > 0) {
        activity.timestamps = { start: rpc.startTimestamp };
    }
    else if (startOffsetMs > 0) {
        activity.timestamps = { start: Date.now() - startOffsetMs };
    }
    const [largeImg, smallImg] = await Promise.all([
        resolveAssetKey(appId, rpc.largeImage),
        resolveAssetKey(appId, rpc.smallImage),
    ]);
    const assets = {};
    if (largeImg) {
        assets.large_image = largeImg;
        if (rpc.largeText?.trim())
            assets.large_text = rpc.largeText.trim();
    }
    if (smallImg) {
        assets.small_image = smallImg;
        if (rpc.smallText?.trim())
            assets.small_text = rpc.smallText.trim();
    }
    if (Object.keys(assets).length > 0)
        activity.assets = assets;
    const isValidUrl = (u) => u && (u.startsWith("http://") || u.startsWith("https://"));
    const buttons = [];
    const buttonUrls = [];
    if (rpc.button1Text?.trim() && isValidUrl(rpc.button1Url?.trim())) {
        buttons.push(rpc.button1Text.trim());
        buttonUrls.push(rpc.button1Url.trim());
    }
    if (rpc.button2Text?.trim() && isValidUrl(rpc.button2Url?.trim())) {
        buttons.push(rpc.button2Text.trim());
        buttonUrls.push(rpc.button2Url.trim());
    }
    if (buttons.length > 0) {
        activity.buttons = buttons;
        activity.metadata = { button_urls: buttonUrls };
    }
    return activity;
}
async function applyRpc() {
    const activity = await buildActivityPayload();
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
    const { rpc } = getStorage();
    if (!rpc.enabled) {
        clearRpc();
        return;
    }
    if (rpc.gameSpoofing && !rpc.epochGameTimestamp) {
        rpc.epochGameTimestamp = Date.now();
    }
    void applyRpc();
    rpcTimer = setInterval(() => {
        if (getStorage().rpc.enabled) {
            void applyRpc();
        }
    }, 60000);
}
function stopRpcLoop() {
    if (rpcTimer) {
        clearInterval(rpcTimer);
        rpcTimer = null;
    }
}const SUPPORTED_TASKS = [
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
        this.logs = [line, ...this.logs].slice(0, 100);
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
    isExpired(q) {
        return Date.now() > new Date(q.config.expires_at).getTime();
    }
    isCompleted(q) {
        return Boolean(q.user_status?.completed_at);
    }
    hasClaimed(q) {
        return Boolean(q.user_status?.claimed_at);
    }
    getTasks(q) {
        return (q.config.task_config_v2 || q.config.task_config)?.tasks || {};
    }
    async fetchQuests(includeExcluded = false) {
        const RestAPI = getRestAPI();
        if (!RestAPI?.get)
            throw new Error("RestAPI unavailable");
        const res = await RestAPI.get({ url: "/quests/@me" });
        const body = res?.body ?? res;
        if (body?.quest_enrollment_blocked_until) {
            throw new Error(`Quest enrollment blocked until ${body.quest_enrollment_blocked_until}`);
        }
        const quests = Array.isArray(body?.quests) ? [...body.quests] : [];
        if (includeExcluded && Array.isArray(body?.excluded_quests)) {
            for (const ex of body.excluded_quests) {
                if (!ex?.id)
                    continue;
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
                }
                catch {
                    // skip unreachable excluded quest
                }
            }
        }
        return quests;
    }
    filterValid(quests) {
        return quests.filter((q) => !this.isCompleted(q) && !this.isExpired(q));
    }
    filterClaimable(quests) {
        return quests.filter((q) => this.isCompleted(q) && !this.hasClaimed(q));
    }
    stopAll() {
        this.stopped = true;
        this.running = false;
        for (const cancel of this.abortHandles)
            cancel();
        this.abortHandles.clear();
        this.log("Stopped Quest runner.");
    }
    async enroll(quest, isAndroid) {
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
    async claimReward(quest) {
        const RestAPI = getRestAPI();
        const name = quest.config.messages?.quest_name || quest.config.application?.name || quest.id;
        if (!this.isCompleted(quest) || this.hasClaimed(quest))
            return false;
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
        }
        catch (err) {
            const body = err?.body ?? err;
            if (body?.captcha_key || body?.captcha_sitekey) {
                this.log(`[${name}] Captcha required — claim this reward manually in Discord Quests tab.`);
            }
            else {
                this.log(`[${name}] Claim failed: ${err?.message || "Unknown error"}`);
            }
            return false;
        }
    }
    async claimAllRewards() {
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
                if (await this.claimReward(q))
                    claimed++;
                await this.sleep(1000).catch(() => { });
            }
            return `Claimed ${claimed}/${claimable.length} quest reward(s).`;
        }
        catch (e) {
            this.log(`Claim check failed: ${e?.message || e}`);
            return `Claim failed: ${e?.message || e}`;
        }
    }
    async runAllValid() {
        if (this.running)
            return "Quest runner is already active.";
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
        const name = quest.config.messages?.quest_name || quest.config.application?.name || quest.id;
        const tasks = this.getTasks(quest);
        const isAndroid = Boolean(tasks.WATCH_VIDEO_ON_MOBILE) && !Boolean(tasks.WATCH_VIDEO);
        if (!quest.user_status?.enrolled_at) {
            this.log(`[${name}] Enrolling (${isAndroid ? "Mobile" : "Desktop"})...`);
            try {
                await this.enroll(quest, isAndroid);
            }
            catch (e) {
                this.log(`[${name}] Enroll failed: ${e?.message || e}`);
                return;
            }
        }
        else {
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
    async runVideo(quest, name, secondsNeeded, initialDone) {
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
                    if (completed)
                        break;
                }
                catch (e) {
                    this.log(`[${name}] Video error: ${e?.message || e}`);
                }
            }
            if (timestamp >= secondsNeeded)
                break;
            await this.sleep(intervalSec * 1000).catch(() => { });
        }
        if (!completed && !this.stopped) {
            await RestAPI.post({
                url: `/quests/${quest.id}/video-progress`,
                body: { timestamp: secondsNeeded },
            }).catch(() => { });
        }
        if (!this.stopped) {
            this.log(`[${name}] Video quest completed!`);
        }
    }
    async runPlayPlatform(quest, name, secondsNeeded, taskName) {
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
                if (this.isCompleted(quest) || updatedDone >= secondsNeeded)
                    break;
            }
            catch (e) {
                this.log(`[${name}] Heartbeat error: ${e?.message || e}`);
            }
            await this.sleep(intervalSec * 1000).catch(() => { });
        }
        if (!this.stopped) {
            const res = await RestAPI.post({
                url: `/quests/${quest.id}/heartbeat`,
                body: { application_id: appId, terminal: true },
            }).catch(() => null);
            if (res)
                quest.user_status = res?.body ?? res;
            this.log(`[${name}] Quest completed!`);
        }
    }
    async runPlayActivity(quest, name, secondsNeeded, taskName) {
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
                if (this.isCompleted(quest) || updatedDone >= secondsNeeded)
                    break;
            }
            catch (e) {
                this.log(`[${name}] Activity error: ${e?.message || e}`);
            }
            await this.sleep(intervalSec * 1000).catch(() => { });
        }
        if (!this.stopped) {
            const res = await RestAPI.post({
                url: `/quests/${quest.id}/heartbeat`,
                body: { stream_key: streamKey, terminal: true },
            }).catch(() => null);
            if (res)
                quest.user_status = res?.body ?? res;
            this.log(`[${name}] Activity quest completed!`);
        }
    }
    async runAchievementInActivity(quest, name, target) {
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
            let authCode = null;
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
            }
            else {
                this.log(`[${name}] Activity progress returned HTTP ${progRes.status}.`);
            }
            // Deauthorize OAuth token
            const tokensRes = await RestAPI.get({ url: "/oauth2/tokens" }).catch(() => null);
            const list = tokensRes?.body ?? tokensRes ?? [];
            const match = Array.isArray(list) ? list.find((t) => t?.application?.id === appId) : null;
            if (match?.id) {
                await RestAPI.del({ url: `/oauth2/tokens/${match.id}` }).catch(() => { });
            }
        }
        catch (e) {
            this.log(`[${name}] Achievement quest error: ${e?.message || e}`);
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
    const base = Math.max(1, interval || 60);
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
                `Master: \`${s.masterEnabled ? "ON" : "OFF"}\` | AFK: \`${s.afk.isOn ? "ON" : "OFF"}\` | RPC: \`${s.rpc.enabled ? "ON" : "OFF"}\` | AI: \`${s.ai.enabled === false ? "OFF" : "ON"}\` (DM: \`${s.ai.dmMode}\`, SRV: \`${s.ai.serverMode}\`)`,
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
        description: "Ask Chrolo AI (Fast/Deep + Web Search) or toggle channel auto-reply",
        options: [
            { name: "prompt", description: "Prompt to ask AI (prefix with !! to force Deep model)", type: 3, required: false },
            { name: "deep", description: "Force Deep model for this question", type: 5, required: false },
            { name: "web", description: "Force web search (DuckDuckGo / Brave) for this question", type: 5, required: false },
            { name: "toggle_channel", description: "Toggle AI auto-reply in this channel", type: 5, required: false },
            { name: "reset_history", description: "Clear your AI conversation history", type: 5, required: false },
            { name: "send", description: "Send AI reply publicly to chat", type: 5, required: false },
        ],
        execute: async (args, ctx) => {
            const prompt = getArg(args, "prompt");
            const forceDeep = Boolean(getArg(args, "deep"));
            const forceWebSearch = Boolean(getArg(args, "web"));
            const toggleCh = getArg(args, "toggle_channel");
            const resetHist = Boolean(getArg(args, "reset_history"));
            const pub = Boolean(getArg(args, "send"));
            const s = getStorage();
            if (s.ai.enabled === false) {
                sendEphemeral(ctx.channel.id, "AI section is currently turned **OFF**. Re-enable it in Plugin Settings -> AI Studio.");
                return;
            }
            const selfId = getCurrentUserId() || "self";
            if (resetHist) {
                delete s.ai.history[selfId];
                if (!prompt && !toggleCh) {
                    sendEphemeral(ctx.channel.id, "Cleared your AI conversation history.");
                    return;
                }
            }
            if (toggleCh) {
                const idx = s.ai.enabledChannels.indexOf(ctx.channel.id);
                if (idx >= 0) {
                    s.ai.enabledChannels.splice(idx, 1);
                    sendEphemeral(ctx.channel.id, "AI auto-reply **disabled** for this channel.");
                }
                else {
                    s.ai.enabledChannels.push(ctx.channel.id);
                    if (s.ai.serverMode === "off")
                        s.ai.serverMode = "selected";
                    sendEphemeral(ctx.channel.id, "AI auto-reply **enabled** for this channel (on mention).");
                }
                if (!prompt)
                    return;
            }
            if (!prompt) {
                sendEphemeral(ctx.channel.id, "Provide a `prompt`, `toggle_channel: true`, or `reset_history: true`.");
                return;
            }
            try {
                const reply = await generateAiReply(selfId, prompt, {
                    forceDeep,
                    forceWebSearch,
                    locationLabel: ctx.channel.name ? `#${ctx.channel.name}` : undefined,
                });
                if (pub) {
                    await sendChannelMessage(ctx.channel.id, reply.slice(0, 1950));
                }
                else {
                    sendEphemeral(ctx.channel.id, reply.slice(0, 1950));
                }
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
            if (getStorage().ai.enabled === false) {
                sendEphemeral(ctx.channel.id, "AI section is currently turned **OFF**. Re-enable it in Plugin Settings -> AI Studio.");
                return;
            }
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
        description: "Control Chrolo Rich Presence, PlayStation/Crunchyroll spoof & Game Spoofing",
        options: [
            { name: "enabled", description: "Enable or disable RPC", type: 5, required: true },
            { name: "spoof", description: "App spoof: playstation | crunchyroll | none", type: 3, required: false },
            { name: "game", description: "Game spoof key (e.g. minecraft, valorant, cs2, none)", type: 3, required: false },
            { name: "type", description: "Activity type: playing | streaming | listening | watching | competing", type: 3, required: false },
            { name: "name", description: "Custom activity name", type: 3, required: false },
            { name: "details", description: "Custom details line", type: 3, required: false },
            { name: "state", description: "Custom state line", type: 3, required: false },
        ],
        execute: async (args, ctx) => {
            const enabled = Boolean(getArg(args, "enabled"));
            const spoof = getArg(args, "spoof");
            const game = getArg(args, "game");
            const typeStr = getArg(args, "type");
            const name = getArg(args, "name");
            const details = getArg(args, "details");
            const state = getArg(args, "state");
            const { rpc } = getStorage();
            rpc.enabled = enabled;
            if (spoof !== undefined) {
                const sk = spoof.toLowerCase();
                if (sk === "playstation" || sk === "ps5") {
                    rpc.spoofEnabled = true;
                    rpc.spoofType = "playstation";
                    rpc.platform = "ps5";
                }
                else if (sk === "crunchyroll") {
                    rpc.spoofEnabled = true;
                    rpc.spoofType = "crunchyroll";
                }
                else {
                    rpc.spoofEnabled = false;
                    rpc.spoofType = "none";
                }
            }
            if (game !== undefined) {
                const key = game.toLowerCase();
                if (key === "none" || key === "off") {
                    rpc.gameSpoofing = false;
                    rpc.selectedGame = "none";
                }
                else if (SPOOF_GAMES[key]) {
                    rpc.gameSpoofing = true;
                    rpc.selectedGame = key;
                    rpc.epochGameTimestamp = Date.now();
                }
            }
            if (typeStr !== undefined) {
                const map = {
                    playing: 0,
                    streaming: 1,
                    listening: 2,
                    watching: 3,
                    competing: 5,
                };
                if (map[typeStr.toLowerCase()] !== undefined) {
                    rpc.type = map[typeStr.toLowerCase()];
                }
            }
            if (name !== undefined)
                rpc.name = name;
            if (details !== undefined)
                rpc.details = details;
            if (state !== undefined)
                rpc.state = state;
            if (enabled) {
                startRpcLoop();
                await applyRpc();
                const modeLabel = rpc.gameSpoofing
                    ? `Game: ${rpc.selectedGame}`
                    : rpc.spoofEnabled && rpc.spoofType !== "none"
                        ? `${rpc.name} (${rpc.spoofType})`
                        : rpc.name;
                sendEphemeral(ctx.channel.id, `RPC **enabled** — \`${modeLabel}\`.`);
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
        description: "Auto-complete active Discord quests or claim completed rewards",
        options: [
            { name: "action", description: "start | stop | list | claim", type: 3, required: false },
        ],
        execute: async (args, ctx) => {
            const action = (getArg(args, "action") || "start").toLowerCase();
            if (action === "stop") {
                questRunner.stopAll();
                sendEphemeral(ctx.channel.id, "Stopped Quest runner.");
                return;
            }
            if (action === "claim") {
                const summary = await questRunner.claimAllRewards();
                sendEphemeral(ctx.channel.id, summary);
                return;
            }
            if (action === "list") {
                try {
                    const valid = questRunner.filterValid(await questRunner.fetchQuests(true));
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
            sendEphemeral(ctx.channel.id, "Started Quest auto-completer. Check Plugin Settings -> Quests & Clone for live logs.");
            void questRunner.runAllValid();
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
}const { ScrollView, View, Text, TouchableOpacity, TextInput, Image, Animated, Easing } = common.ReactNative;
const TABS = [
    { key: "general", label: "General", icon: "⚙️" },
    { key: "rpc", label: "RPC Studio", icon: "🎮" },
    { key: "ai", label: "AI Studio", icon: "🧠" },
    { key: "tools", label: "Quests & Clone", icon: "🏆" },
    { key: "auto", label: "Automation", icon: "⚡" },
];
const COLORS = {
    cardBg: "#1E1F26",
    cardBgSolid: "#1E1F26",
    cardBorder: "#2E303B",
    cardBorderGlow: "#39406E",
    inputBg: "#14151A",
    inputBorder: "#383A47",
    accent: "#5865F2",
    accentSoft: "#262B52",
    accentGlow: "#5865F2",
    green: "#23A55A",
    greenGlow: "#23A55A",
    danger: "#DA373C",
    dangerGlow: "#DA373C",
    amber: "#F0B232",
    amberGlow: "#F0B232",
    cyan: "#06B6D4",
    cyanGlow: "#06B6D4",
    purple: "#A855F7",
    purpleGlow: "#A855F7",
    pink: "#EC4899",
    pinkGlow: "#EC4899",
    text: "#F2F3F5",
    muted: "#949BA4",
    overlay: "#111217",
};
function GlassCard({ title, accent = COLORS.accent, subtitle, children, }) {
    const scaleAnim = common.React.useRef(new Animated.Value(0)).current;
    common.React.useEffect(() => {
        Animated.spring(scaleAnim, {
            toValue: 1,
            tension: 50,
            friction: 7,
            useNativeDriver: true,
        }).start();
    }, []);
    return (common.React.createElement(Animated.View, { style: {
            transform: [{ scale: scaleAnim }],
            marginHorizontal: 12,
            marginBottom: 14,
        } },
        common.React.createElement(View, { style: {
                backgroundColor: COLORS.cardBg,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: COLORS.cardBorder,
                padding: 16,
            } },
            common.React.createElement(View, { style: { flexDirection: "row", alignItems: "center", marginBottom: subtitle ? 6 : 12 } },
                common.React.createElement(View, { style: {
                        width: 4,
                        height: 20,
                        borderRadius: 2,
                        backgroundColor: accent,
                        marginRight: 10,
                    } }),
                common.React.createElement(Text, { style: { color: COLORS.text, fontWeight: "800", fontSize: 16, letterSpacing: 0.3 } }, title)),
            subtitle ? (common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 12, marginBottom: 12, lineHeight: 16 } }, subtitle)) : null,
            children)));
}
function ToggleRow({ label, subLabel, value, onValueChange, accent = COLORS.accent, }) {
    const [checked, setChecked] = common.React.useState(Boolean(value));
    const anim = common.React.useRef(new Animated.Value(value ? 1 : 0)).current;
    const pulseAnim = common.React.useRef(new Animated.Value(1)).current;
    common.React.useEffect(() => {
        const next = Boolean(value);
        setChecked(next);
        Animated.spring(anim, {
            toValue: next ? 1 : 0,
            tension: 100,
            friction: 8,
            useNativeDriver: false,
        }).start();
    }, [value]);
    const handlePress = () => {
        const next = !checked;
        setChecked(next);
        Animated.parallel([
            Animated.spring(anim, {
                toValue: next ? 1 : 0,
                tension: 100,
                friction: 8,
                useNativeDriver: false,
            }),
            Animated.sequence([
                Animated.timing(pulseAnim, {
                    toValue: 1.08,
                    duration: 100,
                    easing: Easing.out(Easing.ease),
                    useNativeDriver: true,
                }),
                Animated.timing(pulseAnim, {
                    toValue: 1,
                    duration: 150,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
            ]),
        ]).start();
        onValueChange(next);
    };
    const translateX = anim.interpolate({
        inputRange: [0, 1],
        outputRange: [2, 24],
    });
    const trackBg = anim.interpolate({
        inputRange: [0, 1],
        outputRange: ["#4E5058", accent],
    });
    return (common.React.createElement(TouchableOpacity, { activeOpacity: 0.7, onPress: handlePress, style: {
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderBottomColor: "#262832",
        } },
        common.React.createElement(View, { style: { flex: 1, paddingRight: 12 } },
            common.React.createElement(Text, { style: { color: COLORS.text, fontSize: 14, fontWeight: "600", letterSpacing: 0.2 } }, label),
            subLabel ? (common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 11, marginTop: 3, lineHeight: 15 } }, subLabel)) : null),
        common.React.createElement(Animated.View, { style: { transform: [{ scale: pulseAnim }] } },
            common.React.createElement(Animated.View, { style: {
                    width: 50,
                    height: 28,
                    borderRadius: 14,
                    backgroundColor: trackBg,
                    justifyContent: "center",
                } },
                common.React.createElement(Animated.View, { style: {
                        width: 24,
                        height: 24,
                        borderRadius: 12,
                        backgroundColor: "#FFFFFF",
                        transform: [{ translateX }],
                    } })))));
}
function FieldInput({ label, value, placeholder, onChange, keyboardType = "default", multiline = false, }) {
    const initial = value ?? "";
    const [local, setLocal] = common.React.useState(initial);
    const [focused, setFocused] = common.React.useState(false);
    const lastPropRef = common.React.useRef(initial);
    const lastWrittenRef = common.React.useRef(initial);
    const focusAnim = common.React.useRef(new Animated.Value(0)).current;
    common.React.useEffect(() => {
        const propVal = value ?? "";
        if (propVal !== lastPropRef.current) {
            lastPropRef.current = propVal;
            if (propVal !== lastWrittenRef.current) {
                lastWrittenRef.current = propVal;
                setLocal(propVal);
            }
        }
    }, [value]);
    common.React.useEffect(() => {
        Animated.timing(focusAnim, {
            toValue: focused ? 1 : 0,
            duration: 200,
            easing: Easing.out(Easing.ease),
            useNativeDriver: false,
        }).start();
    }, [focused]);
    const borderColor = focusAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [COLORS.inputBorder, COLORS.accent],
    });
    return (common.React.createElement(View, { style: { marginBottom: 12 } },
        common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 12, fontWeight: "700", marginBottom: 6, letterSpacing: 0.3 } }, label),
        common.React.createElement(Animated.View, { style: {
                borderRadius: 10,
                borderWidth: 1,
                borderColor,
                backgroundColor: COLORS.inputBg,
            } },
            common.React.createElement(TextInput, { value: local, editable: true, placeholder: placeholder || "", placeholderTextColor: "#5C606B", keyboardType: keyboardType, multiline: multiline, autoCapitalize: "none", autoCorrect: false, onFocus: () => setFocused(true), onBlur: () => setFocused(false), onChangeText: (next) => {
                    lastWrittenRef.current = next;
                    setLocal(next);
                    onChange(next);
                }, style: {
                    color: COLORS.text,
                    paddingHorizontal: 14,
                    paddingVertical: multiline ? 12 : 10,
                    fontSize: 14,
                    minHeight: multiline ? 72 : 42,
                } }))));
}
function ChipRow({ label, options, selected, onSelect, }) {
    return (common.React.createElement(View, { style: { marginBottom: 12 } },
        label ? (common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 12, fontWeight: "700", marginBottom: 7, letterSpacing: 0.3 } }, label)) : null,
        common.React.createElement(View, { style: { flexDirection: "row", flexWrap: "wrap", gap: 7 } }, options.map((opt) => {
            const active = selected === opt.value;
            return (common.React.createElement(TouchableOpacity, { key: String(opt.value), activeOpacity: 0.75, onPress: () => onSelect(opt.value), style: {
                    paddingHorizontal: 14,
                    paddingVertical: 7,
                    borderRadius: 18,
                    backgroundColor: active ? COLORS.accent : COLORS.inputBg,
                    borderWidth: 1,
                    borderColor: active ? COLORS.accent : COLORS.inputBorder,
                } },
                common.React.createElement(Text, { style: { color: active ? "#FFFFFF" : COLORS.muted, fontSize: 12, fontWeight: "700" } }, opt.label)));
        }))));
}
function ActionButton({ title, onPress, color = COLORS.accent, }) {
    const scaleAnim = common.React.useRef(new Animated.Value(1)).current;
    const handlePressIn = () => {
        Animated.spring(scaleAnim, {
            toValue: 0.96,
            tension: 300,
            friction: 10,
            useNativeDriver: true,
        }).start();
    };
    const handlePressOut = () => {
        Animated.spring(scaleAnim, {
            toValue: 1,
            tension: 300,
            friction: 10,
            useNativeDriver: true,
        }).start();
    };
    return (common.React.createElement(TouchableOpacity, { activeOpacity: 1, onPress: onPress, onPressIn: handlePressIn, onPressOut: handlePressOut },
        common.React.createElement(Animated.View, { style: {
                transform: [{ scale: scaleAnim }],
                backgroundColor: color,
                paddingVertical: 12,
                paddingHorizontal: 16,
                borderRadius: 11,
                alignItems: "center",
                marginTop: 8,
            } },
            common.React.createElement(Text, { style: { color: "#FFFFFF", fontWeight: "800", fontSize: 14, letterSpacing: 0.5 } }, title))));
}
function ListItemRow({ title, subtitle, onPress, }) {
    const scaleAnim = common.React.useRef(new Animated.Value(1)).current;
    const handlePressIn = () => {
        Animated.timing(scaleAnim, {
            toValue: 0.98,
            duration: 100,
            useNativeDriver: true,
        }).start();
    };
    const handlePressOut = () => {
        Animated.timing(scaleAnim, {
            toValue: 1,
            duration: 100,
            useNativeDriver: true,
        }).start();
    };
    return (common.React.createElement(TouchableOpacity, { activeOpacity: 1, onPress: onPress, onPressIn: handlePressIn, onPressOut: handlePressOut },
        common.React.createElement(Animated.View, { style: {
                transform: [{ scale: scaleAnim }],
                backgroundColor: COLORS.inputBg,
                borderRadius: 11,
                borderWidth: 1,
                borderColor: COLORS.cardBorder,
                paddingHorizontal: 14,
                paddingVertical: 10,
                marginTop: 7,
            } },
            common.React.createElement(Text, { style: { color: COLORS.text, fontSize: 13, fontWeight: "600" } }, title),
            subtitle ? common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 11, marginTop: 3 } }, subtitle) : null)));
}
function StatusPill({ label, active }) {
    const pulseAnim = common.React.useRef(new Animated.Value(1)).current;
    common.React.useEffect(() => {
        if (active) {
            const pulse = Animated.loop(Animated.sequence([
                Animated.timing(pulseAnim, {
                    toValue: 1.05,
                    duration: 1000,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
                Animated.timing(pulseAnim, {
                    toValue: 1,
                    duration: 1000,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
            ]));
            pulse.start();
            return () => pulse.stop();
        }
    }, [active]);
    return (common.React.createElement(Animated.View, { style: {
            transform: [{ scale: active ? pulseAnim : 1 }],
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 14,
            backgroundColor: active ? "#1F4732" : "#2B2D38",
            borderWidth: 1,
            borderColor: active ? COLORS.green : "#383A47",
        } },
        common.React.createElement(Text, { style: { color: active ? "#57F287" : COLORS.muted, fontSize: 11, fontWeight: "800", letterSpacing: 0.5 } }, label)));
}
function parseCsvList(raw) {
    return raw
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
}
function ModelDiscoveryPanel({ tier, provider, baseUrl, apiKey, activeModel, onSelectActive, onAddAllToPool, }) {
    const [loading, setLoading] = common.React.useState(false);
    const [models, setModels] = common.React.useState([]);
    const [showList, setShowList] = common.React.useState(false);
    const [filter, setFilter] = common.React.useState("");
    const [errMsg, setErrMsg] = common.React.useState("");
    const runFetch = () => {
        if (loading)
            return;
        setLoading(true);
        setErrMsg("");
        discoverModels(provider, baseUrl, apiKey)
            .then((list) => {
            setModels(list);
            toasts.showToast(`Fetched ${list.length} available model(s)`);
        })
            .catch((e) => {
            const msg = String(e?.message || e);
            setErrMsg(msg);
            toasts.showToast(msg.slice(0, 80));
        })
            .finally(() => setLoading(false));
    };
    const filtered = models.filter((m) => !filter.trim() || m.toLowerCase().includes(filter.trim().toLowerCase()));
    const tierLabel = tier === "fast" ? "Fast" : "Deep";
    return (common.React.createElement(View, { style: {
            backgroundColor: COLORS.inputBg,
            borderRadius: 13,
            borderWidth: 1,
            borderColor: COLORS.cardBorder,
            padding: 13,
            marginTop: 10,
            marginBottom: 10,
        } },
        common.React.createElement(View, { style: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 } },
            common.React.createElement(Text, { style: { color: COLORS.text, fontSize: 13, fontWeight: "800", letterSpacing: 0.3 } },
                "Model Discovery (",
                tierLabel,
                ")"),
            models.length > 0 && (common.React.createElement(View, { style: { flexDirection: "row", alignItems: "center", gap: 9 } },
                common.React.createElement(Text, { style: { color: "#57F287", fontSize: 11, fontWeight: "800" } },
                    models.length,
                    " ready"),
                common.React.createElement(TouchableOpacity, { onPress: runFetch, style: {
                        paddingHorizontal: 11,
                        paddingVertical: 5,
                        borderRadius: 10,
                        backgroundColor: "#153B52",
                        borderWidth: 1,
                        borderColor: "#0EA5E9",
                    } },
                    common.React.createElement(Text, { style: { color: "#38BDF8", fontSize: 11, fontWeight: "800" } }, loading ? "Refreshing..." : "Refresh"))))),
        models.length === 0 ? (common.React.createElement(ActionButton, { title: loading ? "Fetching Available Models..." : "Fetch Available Models", color: "#0EA5E9", glow: "rgba(14, 165, 233, 0.4)", onPress: runFetch })) : (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(ActionButton, { title: `Add All ${models.length} Available Models to ${tierLabel} Pool`, color: "#23A55A", glow: COLORS.greenGlow, onPress: () => {
                    const added = onAddAllToPool(models);
                    toasts.showToast(added > 0
                        ? `Added ${added} model(s) to ${tierLabel} pool`
                        : `All ${models.length} models already in ${tierLabel} pool`);
                } }),
            common.React.createElement(TouchableOpacity, { onPress: () => setShowList(!showList), style: { alignItems: "center", paddingTop: 10, paddingBottom: 2 } },
                common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 12, fontWeight: "700" } }, showList ? "Hide Model List ▲" : `Pick Individual Model (${models.length}) ▼`)))),
        errMsg ? (common.React.createElement(Text, { style: { color: "#F87171", fontSize: 11, marginTop: 7 } }, errMsg)) : null,
        models.length > 0 && showList && (common.React.createElement(View, { style: { marginTop: 10 } },
            common.React.createElement(FieldInput, { label: "Filter Models", value: filter, placeholder: "Search e.g. flash, gpt, claude...", onChange: setFilter }),
            common.React.createElement(View, { style: { gap: 7 } }, filtered.slice(0, 25).map((m) => {
                const isActive = activeModel === m;
                return (common.React.createElement(TouchableOpacity, { key: m, onPress: () => {
                        onSelectActive(m);
                        toasts.showToast(`Selected ${m}`);
                    }, style: {
                        paddingHorizontal: 11,
                        paddingVertical: 9,
                        borderRadius: 9,
                        backgroundColor: isActive ? COLORS.accentSoft : COLORS.cardBgSolid,
                        borderWidth: 1,
                        borderColor: isActive ? COLORS.accent : COLORS.cardBorder,
                    } },
                    common.React.createElement(Text, { numberOfLines: 1, style: { color: isActive ? "#FFFFFF" : COLORS.text, fontSize: 12, fontWeight: "600" } }, m)));
            }))))));
}
function ConnectedModelsPanel({ tier, models, onAddCurrent, onClearAll, onToggle, onRemove, onTest, }) {
    const [expanded, setExpanded] = common.React.useState(false);
    const tierLabel = tier === "fast" ? "Fast" : "Deep";
    const activeCount = models.filter((m) => m.enabled).length;
    const visibleModels = expanded ? models : models.slice(0, 4);
    return (common.React.createElement(View, { style: { marginTop: 8 } },
        common.React.createElement(ActionButton, { title: `+ Add Current Model to ${tierLabel} Pool`, color: "#5865F2", glow: COLORS.accentGlow, onPress: onAddCurrent }),
        models.length > 0 && (common.React.createElement(View, { style: { marginTop: 12, gap: 9 } },
            common.React.createElement(View, { style: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" } },
                common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 12, fontWeight: "800", letterSpacing: 0.3 } },
                    tierLabel,
                    " Pool: ",
                    activeCount,
                    "/",
                    models.length,
                    " active"),
                common.React.createElement(TouchableOpacity, { onPress: onClearAll, style: {
                        paddingHorizontal: 11,
                        paddingVertical: 5,
                        borderRadius: 9,
                        backgroundColor: "#4A1F24",
                    } },
                    common.React.createElement(Text, { style: { color: "#F87171", fontSize: 11, fontWeight: "800" } }, "Clear Pool"))),
            visibleModels.map((item) => (common.React.createElement(View, { key: item.id, style: {
                    backgroundColor: COLORS.inputBg,
                    borderRadius: 11,
                    borderWidth: 1,
                    borderColor: item.enabled ? COLORS.green : COLORS.cardBorder,
                    padding: 11,
                } },
                common.React.createElement(Text, { style: { color: COLORS.text, fontSize: 13, fontWeight: "800" } },
                    item.provider,
                    ":",
                    item.modelId),
                common.React.createElement(Text, { numberOfLines: 1, style: { color: COLORS.muted, fontSize: 11, marginTop: 3 } },
                    item.baseUrl || "Default Base URL",
                    " \u2022 ",
                    item.apiKey ? "Custom Key" : "Inherited/No Key"),
                common.React.createElement(View, { style: { flexDirection: "row", gap: 7, marginTop: 10 } },
                    common.React.createElement(TouchableOpacity, { onPress: () => onToggle(item.id), style: {
                            paddingHorizontal: 11,
                            paddingVertical: 6,
                            borderRadius: 9,
                            backgroundColor: item.enabled ? "#1F4732" : "#2B2D38",
                        } },
                        common.React.createElement(Text, { style: { color: item.enabled ? "#57F287" : COLORS.muted, fontSize: 11, fontWeight: "800" } }, item.enabled ? "ON" : "OFF")),
                    common.React.createElement(TouchableOpacity, { onPress: () => onTest(item), style: {
                            paddingHorizontal: 11,
                            paddingVertical: 6,
                            borderRadius: 9,
                            backgroundColor: COLORS.accentSoft,
                        } },
                        common.React.createElement(Text, { style: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" } }, "Test")),
                    common.React.createElement(TouchableOpacity, { onPress: () => onRemove(item.id), style: {
                            paddingHorizontal: 11,
                            paddingVertical: 6,
                            borderRadius: 9,
                            backgroundColor: "#4A1F24",
                        } },
                        common.React.createElement(Text, { style: { color: "#F87171", fontSize: 11, fontWeight: "800" } }, "Remove")))))),
            models.length > 4 && (common.React.createElement(TouchableOpacity, { onPress: () => setExpanded(!expanded), style: { alignItems: "center", paddingVertical: 5 } },
                common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 12, fontWeight: "700" } }, expanded ? "Show Fewer ▲" : `Show All ${models.length} Connected Models ▼`)))))));
}
function ServerTargetAndImagePanel({ onAddChannelAlways, onAddChannelMention, onAddServerMention, }) {
    const [guilds, setGuilds] = common.React.useState([]);
    const [scanned, setScanned] = common.React.useState(false);
    const [filter, setFilter] = common.React.useState("");
    const [selectedGuildId, setSelectedGuildId] = common.React.useState("");
    const [selectedChannelId, setSelectedChannelId] = common.React.useState("");
    const [targetChannelId, setTargetChannelId] = common.React.useState("");
    const [prompt, setPrompt] = common.React.useState("");
    const [busy, setBusy] = common.React.useState(null);
    const [status, setStatus] = common.React.useState("");
    const detect = () => {
        const list = getDetectedGuilds();
        setGuilds(list);
        setScanned(true);
        if (list.length === 0) {
            setStatus("No joined servers found in Discord cache yet. Open a server first, then tap Detect.");
            toasts.showToast("No servers detected");
            return;
        }
        const keepGuild = list.find((g) => g.id === selectedGuildId) || list[0];
        setSelectedGuildId(keepGuild.id);
        const preferredCh = keepGuild.channels.find((c) => c.id === selectedChannelId) || keepGuild.channels[0];
        if (preferredCh) {
            setSelectedChannelId(preferredCh.id);
            setTargetChannelId(preferredCh.id);
        }
        toasts.showToast(`Detected ${list.length} servers`);
    };
    const selectedGuild = guilds.find((g) => g.id === selectedGuildId) || null;
    const selectedChannel = selectedGuild?.channels.find((c) => c.id === selectedChannelId) || selectedGuild?.channels[0] || null;
    const filteredGuilds = guilds.filter((g) => !filter.trim() || g.name.toLowerCase().includes(filter.trim().toLowerCase()));
    const pickGuild = (g) => {
        setSelectedGuildId(g.id);
        const defaultCh = g.channels[0];
        const nextId = defaultCh?.id || "";
        setSelectedChannelId(nextId);
        if (nextId)
            setTargetChannelId(nextId);
    };
    const pickChannel = (chId) => {
        setSelectedChannelId(chId);
        setTargetChannelId(chId);
    };
    const activeTargetId = targetChannelId.trim() || selectedChannel?.id || "";
    const handleSendAi = () => {
        if (!prompt.trim() || !activeTargetId) {
            toasts.showToast("Enter a message/prompt and target Channel ID");
            return;
        }
        setBusy("ai");
        setStatus(`Sending AI message to ${selectedChannel ? `#${selectedChannel.name}` : activeTargetId}...`);
        sendAiPromptToChannel(prompt, activeTargetId)
            .then((reply) => {
            setBusy(null);
            setStatus(`Sent AI reply: ${reply.slice(0, 120)}`);
            toasts.showToast("AI message sent");
        })
            .catch((e) => {
            setBusy(null);
            const msg = `Send AI failed: ${e?.message || e}`;
            setStatus(msg);
            toasts.showToast(msg);
        });
    };
    const handleSendImage = () => {
        if (!prompt.trim() || !activeTargetId) {
            toasts.showToast("Enter an image prompt and target Channel ID");
            return;
        }
        setBusy("img");
        setStatus(`Generating SD3 image for ${selectedChannel ? `#${selectedChannel.name}` : activeTargetId}...`);
        generateNvidiaImage(prompt, activeTargetId)
            .then(() => {
            setBusy(null);
            setStatus(`Image generated & sent to ${activeTargetId}`);
            toasts.showToast("Image sent!");
        })
            .catch((e) => {
            setBusy(null);
            const msg = `Image failed: ${e?.message || e}`;
            setStatus(msg);
            toasts.showToast(msg);
        });
    };
    return (common.React.createElement(View, { style: {
            backgroundColor: "#191C2B",
            borderWidth: 1,
            borderColor: "#3B4275",
            borderRadius: 13,
            padding: 12,
            marginVertical: 12,
        } },
        common.React.createElement(Text, { style: { color: COLORS.text, fontSize: 13, fontWeight: "800", marginBottom: 5, letterSpacing: 0.3 } }, "Server Detector, Direct AI Send & Image Target"),
        common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 11, marginBottom: 10, lineHeight: 15 } }, "Detect servers, auto-pick #general, add to AI auto-reply, or send AI text / Nvidia SD3 images directly."),
        common.React.createElement(ActionButton, { title: scanned ? `Refresh Detected Servers (${guilds.length})` : "Detect Servers & Channels", color: "#6366F1", glow: "rgba(99, 102, 241, 0.4)", onPress: detect }),
        guilds.length > 0 && (common.React.createElement(View, { style: { marginTop: 10 } },
            guilds.length > 6 && (common.React.createElement(FieldInput, { label: "Filter Servers", value: filter, placeholder: "Type server name...", onChange: setFilter })),
            common.React.createElement(ChipRow, { label: `Select Server (${filteredGuilds.length})`, options: filteredGuilds.slice(0, 20).map((g) => ({ value: g.id, label: g.name })), selected: selectedGuild?.id, onSelect: (gid) => {
                    const found = guilds.find((g) => g.id === gid);
                    if (found)
                        pickGuild(found);
                } }),
            selectedGuild && selectedGuild.channels.length > 0 && (common.React.createElement(ChipRow, { label: `Text Channels in ${selectedGuild.name} (#general first)`, options: selectedGuild.channels.slice(0, 20).map((c) => ({
                    value: c.id,
                    label: `#${c.name}`,
                })), selected: selectedChannel?.id, onSelect: pickChannel })),
            selectedGuild && (common.React.createElement(View, { style: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginBottom: 12 } },
                selectedChannel && (common.React.createElement(common.React.Fragment, null,
                    common.React.createElement(TouchableOpacity, { onPress: () => onAddChannelAlways(selectedChannel.id, `#${selectedChannel.name}`), style: {
                            paddingHorizontal: 11,
                            paddingVertical: 8,
                            borderRadius: 9,
                            backgroundColor: "#1F4732",
                            borderWidth: 1,
                            borderColor: COLORS.green,
                        } },
                        common.React.createElement(Text, { style: { color: "#86EFAC", fontSize: 11, fontWeight: "800" } }, `+ Add #${selectedChannel.name} (Always Reply)`)),
                    common.React.createElement(TouchableOpacity, { onPress: () => onAddChannelMention(selectedChannel.id, `#${selectedChannel.name}`), style: {
                            paddingHorizontal: 11,
                            paddingVertical: 8,
                            borderRadius: 9,
                            backgroundColor: "#262B52",
                            borderWidth: 1,
                            borderColor: COLORS.accent,
                        } },
                        common.React.createElement(Text, { style: { color: "#C7D2FE", fontSize: 11, fontWeight: "800" } }, `+ Add #${selectedChannel.name} (Mention)`)))),
                common.React.createElement(TouchableOpacity, { onPress: () => onAddServerMention(selectedGuild.id, selectedGuild.name), style: {
                        paddingHorizontal: 11,
                        paddingVertical: 8,
                        borderRadius: 9,
                        backgroundColor: "#352354",
                        borderWidth: 1,
                        borderColor: "#A855F7",
                    } },
                    common.React.createElement(Text, { style: { color: "#E9D5FF", fontSize: 11, fontWeight: "800" } }, `+ Add Server "${selectedGuild.name}" (Mention)`)))))),
        common.React.createElement(View, { style: { marginTop: 8 } },
            common.React.createElement(FieldInput, { label: "Target Channel / DM ID (AI Send & Image Gen)", value: targetChannelId, placeholder: "Pick a server channel above or paste Channel ID...", onChange: setTargetChannelId }),
            activeTargetId ? (common.React.createElement(View, { style: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginBottom: 10 } },
                common.React.createElement(TouchableOpacity, { onPress: () => onAddChannelAlways(activeTargetId, activeTargetId), style: {
                        paddingHorizontal: 11,
                        paddingVertical: 7,
                        borderRadius: 9,
                        backgroundColor: "#1F4732",
                        borderWidth: 1,
                        borderColor: COLORS.green,
                    } },
                    common.React.createElement(Text, { style: { color: "#86EFAC", fontSize: 11, fontWeight: "800" } }, "+ Add Target ID \u2192 Always Reply")),
                common.React.createElement(TouchableOpacity, { onPress: () => onAddChannelMention(activeTargetId, activeTargetId), style: {
                        paddingHorizontal: 11,
                        paddingVertical: 7,
                        borderRadius: 9,
                        backgroundColor: "#262B52",
                        borderWidth: 1,
                        borderColor: COLORS.accent,
                    } },
                    common.React.createElement(Text, { style: { color: "#C7D2FE", fontSize: 11, fontWeight: "800" } }, "+ Target ID \u2192 Mention Reply")))) : null,
            common.React.createElement(FieldInput, { label: "AI Message or Image Prompt", value: prompt, placeholder: "Ask AI to say something or describe an image to send...", multiline: true, onChange: setPrompt }),
            common.React.createElement(View, { style: { flexDirection: "row", gap: 9 } },
                common.React.createElement(View, { style: { flex: 1 } },
                    common.React.createElement(ActionButton, { title: busy === "ai" ? "Sending AI..." : "Send AI Message", color: "#8B5CF6", glow: COLORS.purpleGlow, onPress: handleSendAi })),
                common.React.createElement(View, { style: { flex: 1 } },
                    common.React.createElement(ActionButton, { title: busy === "img" ? "Generating..." : "Generate Image", color: "#EC4899", glow: COLORS.pinkGlow, onPress: handleSendImage }))),
            status ? (common.React.createElement(View, { style: { marginTop: 10 } },
                common.React.createElement(components.Codeblock, null, status))) : null)));
}
function Settings() {
    const s = storage.useProxy(getStorage());
    const [tab, setTab] = common.React.useState("general");
    const [, forceUpdate] = common.React.useReducer((x) => x + 1, 0);
    // Cloner local state
    const [cloneSrc, setCloneSrc] = common.React.useState("");
    const [cloneDst, setCloneDst] = common.React.useState("");
    const [cloneDelCh, setCloneDelCh] = common.React.useState(true);
    const [cloneDelRoles, setCloneDelRoles] = common.React.useState(true);
    const [cloneEmojis, setCloneEmojis] = common.React.useState(false);
    const [cloneInfo, setCloneInfo] = common.React.useState(false);
    // Automation local state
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
    const [aiTestOut, setAiTestOut] = common.React.useState("");
    common.React.useEffect(() => {
        const unsubQ = questRunner.subscribe(forceUpdate);
        const unsubC = serverCloner.subscribe(forceUpdate);
        return () => {
            unsubQ();
            unsubC();
        };
    }, []);
    const appendModelsToPool = (tier, modelIds, provider, apiKey, baseUrl) => {
        const pool = tier === "fast" ? s.ai.fastModels : s.ai.deepModels;
        const existing = new Set(pool.map((m) => `${m.provider}|${m.modelId}|${m.baseUrl}|${m.apiKey}`));
        let added = 0;
        for (const modelId of modelIds) {
            const trimmed = modelId.trim();
            if (!trimmed)
                continue;
            const key = `${provider}|${trimmed}|${baseUrl}|${apiKey}`;
            if (existing.has(key))
                continue;
            existing.add(key);
            pool.push({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                provider,
                modelId: trimmed,
                apiKey,
                baseUrl,
                enabled: true,
            });
            added++;
        }
        if (tier === "fast" && (!s.ai.fastModel?.trim() || (modelIds.length > 1 && !modelIds.includes(s.ai.fastModel.trim())))) {
            s.ai.fastModel = pickPreferredModel("fast", modelIds);
        }
        if (tier === "deep" && (!s.ai.deepModel?.trim() || (modelIds.length > 1 && !modelIds.includes(s.ai.deepModel.trim())))) {
            s.ai.deepModel = pickPreferredModel("deep", modelIds);
        }
        forceUpdate();
        return added;
    };
    const rpcSummary = !s.rpc.enabled
        ? "RPC is currently off"
        : s.rpc.gameSpoofing && SPOOF_GAMES[s.rpc.selectedGame]
            ? `Game Spoof: ${SPOOF_GAMES[s.rpc.selectedGame].name} (${(s.rpc.platform || "ps5").toUpperCase()})`
            : s.rpc.spoofEnabled && s.rpc.spoofType !== "none"
                ? `${s.rpc.name || "Chrolo"} • Spoofing ${s.rpc.spoofType.toUpperCase()}`
                : `${ACTIVITY_TYPES.find((t) => t.value === s.rpc.type)?.label || "Playing"} ${s.rpc.name || "Chrolo"}`;
    return (common.React.createElement(ScrollView, { style: { flex: 1, backgroundColor: "#0D0E12" }, contentContainerStyle: { paddingBottom: 36 }, keyboardShouldPersistTaps: "handled" },
        common.React.createElement(View, { style: {
                margin: 14,
                padding: 18,
                borderRadius: 16,
                backgroundColor: "#171A29",
                borderWidth: 1,
                borderColor: "#39406E",
            } },
            common.React.createElement(View, { style: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" } },
                common.React.createElement(View, null,
                    common.React.createElement(Text, { style: { color: "#FFFFFF", fontSize: 22, fontWeight: "900", letterSpacing: 1 } }, "\u26A1 CHROLO"),
                    common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 12, marginTop: 3, letterSpacing: 0.3 } }, "Revenge Command & Automation Suite")),
                common.React.createElement(StatusPill, { label: s.masterEnabled ? "ACTIVE" : "PAUSED", active: s.masterEnabled })),
            common.React.createElement(View, { style: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 14 } },
                common.React.createElement(StatusPill, { label: `AFK: ${s.afk.isOn ? "ON" : "OFF"}`, active: s.afk.isOn }),
                common.React.createElement(StatusPill, { label: `RPC: ${s.rpc.enabled ? "ON" : "OFF"}`, active: s.rpc.enabled }),
                s.ai.enabled === false ? (common.React.createElement(StatusPill, { label: "AI: OFF", active: false })) : (common.React.createElement(common.React.Fragment, null,
                    common.React.createElement(StatusPill, { label: `AI DM: ${s.ai.dmMode.toUpperCase()}`, active: s.ai.dmMode !== "off" }),
                    common.React.createElement(StatusPill, { label: `AI SRV: ${s.ai.serverMode.toUpperCase()}`, active: s.ai.serverMode !== "off" }))))),
        common.React.createElement(ScrollView, { horizontal: true, showsHorizontalScrollIndicator: false, contentContainerStyle: { paddingHorizontal: 14, paddingBottom: 14, gap: 9 } }, TABS.map((t) => {
            const active = tab === t.key;
            return (common.React.createElement(TouchableOpacity, { key: t.key, activeOpacity: 0.7, onPress: () => setTab(t.key), style: {
                    paddingHorizontal: 17,
                    paddingVertical: 10,
                    borderRadius: 22,
                    backgroundColor: active ? COLORS.accent : COLORS.cardBg,
                    borderWidth: 1,
                    borderColor: active ? COLORS.accent : COLORS.cardBorder,
                } },
                common.React.createElement(Text, { style: { color: active ? "#FFFFFF" : COLORS.muted, fontWeight: "800", fontSize: 13, letterSpacing: 0.5 } },
                    t.icon,
                    " ",
                    t.label)));
        })),
        tab === "general" && (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(GlassCard, { title: "Core Controls" },
                common.React.createElement(ToggleRow, { label: "Enable Chrolo", subLabel: "Master switch for chat handlers, AFK, AI, and automations.", value: s.masterEnabled, onValueChange: (v) => {
                        s.masterEnabled = v;
                        forceUpdate();
                    } }),
                common.React.createElement(ToggleRow, { label: "Enable AI Section", subLabel: "Master switch for all AI chat replies, /chrolo-ai, and /chrolo-img.", value: s.ai.enabled !== false, accent: COLORS.purple, onValueChange: (v) => {
                        s.ai.enabled = v;
                        if (!v)
                            clearAiBatches();
                        forceUpdate();
                    } }),
                common.React.createElement(ToggleRow, { label: "Self-Only Chat Triggers", subLabel: "Only your own messages can trigger chat utilities (calc, currency, IP, embeds).", value: s.allowSelfOnly, onValueChange: (v) => {
                        s.allowSelfOnly = v;
                        forceUpdate();
                    } }),
                common.React.createElement(ToggleRow, { label: "Legacy Prefix Commands", subLabel: "Allows !ping, !say, and !<clipboard> alongside /chrolo-* slash commands.", value: s.utilities.chatPrefixCommands, onValueChange: (v) => {
                        s.utilities.chatPrefixCommands = v;
                        forceUpdate();
                    } }),
                common.React.createElement(View, { style: { marginTop: 12 } },
                    common.React.createElement(FieldInput, { label: "Chat Prefix", value: s.prefix, placeholder: "!", onChange: (v) => {
                            s.prefix = v || "!";
                        } }),
                    !s.allowSelfOnly && (common.React.createElement(FieldInput, { label: "Allowed User IDs (comma separated)", value: s.allowedUsers.join(", "), placeholder: "123456789012345678", onChange: (v) => {
                            s.allowedUsers = parseCsvList(v);
                        } })))),
            common.React.createElement(GlassCard, { title: "Chat Utilities", accent: "#00A8FC", accentGlow: "rgba(0, 168, 252, 0.4)" },
                common.React.createElement(ToggleRow, { label: "Auto Calculator", subLabel: "Evaluates math expressions like 25*(4+2) in chat.", value: s.utilities.calculator, onValueChange: (v) => {
                        s.utilities.calculator = v;
                        forceUpdate();
                    } }),
                common.React.createElement(ToggleRow, { label: "Currency Converter", subLabel: "Converts phrases like '10 usd to inr' or '0.5 btc in usd'.", value: s.utilities.currency, onValueChange: (v) => {
                        s.utilities.currency = v;
                        forceUpdate();
                    } }),
                common.React.createElement(ToggleRow, { label: "IP Lookup", subLabel: "Replies to 'ip 1.1.1.1' with geolocation details.", value: s.utilities.ip, onValueChange: (v) => {
                        s.utilities.ip = v;
                        forceUpdate();
                    } }),
                common.React.createElement(ToggleRow, { label: "Instagram Embed Fix", subLabel: "Replies with kkinstagram.com links for Instagram posts/reels.", value: s.utilities.igFix, onValueChange: (v) => {
                        s.utilities.igFix = v;
                        forceUpdate();
                    } }),
                common.React.createElement(ToggleRow, { label: "YouTube Embed Fix", subLabel: "Replies with koutube.com links for YouTube URLs.", value: s.utilities.ytFix, onValueChange: (v) => {
                        s.utilities.ytFix = v;
                        forceUpdate();
                    } })),
            common.React.createElement(GlassCard, { title: "AFK Mode & Mention Logs", accent: COLORS.amber, accentGlow: COLORS.amberGlow },
                common.React.createElement(ToggleRow, { label: "AFK Auto-Reply", subLabel: "Auto-reply when mentioned or DMed (5 min cooldown per user).", value: s.afk.isOn, accent: COLORS.amber, onValueChange: (v) => {
                        s.afk.isOn = v;
                        if (v)
                            s.afk.startTime = Date.now();
                        forceUpdate();
                    } }),
                common.React.createElement(ToggleRow, { label: "Log Mentions & DMs", subLabel: `Stored logs: ${s.afk.logs.length}/50`, value: s.afk.logsEnabled, onValueChange: (v) => {
                        s.afk.logsEnabled = v;
                        forceUpdate();
                    } }),
                common.React.createElement(View, { style: { marginTop: 12 } },
                    common.React.createElement(FieldInput, { label: "AFK Reason", value: s.afk.reason, placeholder: "I'm currently AFK.", onChange: (v) => {
                            s.afk.reason = v;
                        } })),
                s.afk.logs.length > 0 && (common.React.createElement(common.React.Fragment, null,
                    common.React.createElement(components.Codeblock, null, s.afk.logs
                        .slice(0, 8)
                        .map((l) => `[${l.time}] ${l.user} (${l.guild}/#${l.channel}): ${l.content}`)
                        .join("\n")),
                    common.React.createElement(ActionButton, { title: "Clear AFK Logs", color: COLORS.danger, glow: COLORS.dangerGlow, onPress: () => {
                            s.afk.logs = [];
                            forceUpdate();
                            toasts.showToast("AFK logs cleared");
                        } })))))),
        tab === "rpc" && (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(GlassCard, { title: "Rich Presence Status", subtitle: rpcSummary, accent: COLORS.green, accentGlow: COLORS.greenGlow },
                common.React.createElement(ToggleRow, { label: "Enable RPC", subLabel: "Broadcasts Rich Presence via Discord LOCAL_ACTIVITY_UPDATE.", value: s.rpc.enabled, accent: COLORS.green, onValueChange: (v) => {
                        s.rpc.enabled = v;
                        if (v)
                            startRpcLoop();
                        else {
                            stopRpcLoop();
                            clearRpc();
                        }
                        forceUpdate();
                    } }),
                common.React.createElement(View, { style: { marginTop: 12 } },
                    common.React.createElement(ChipRow, { label: "Activity Type", options: ACTIVITY_TYPES, selected: s.rpc.type, onSelect: (val) => {
                            s.rpc.type = val;
                            forceUpdate();
                            if (s.rpc.enabled)
                                void applyRpc();
                        } }),
                    common.React.createElement(FieldInput, { label: "Name (Top Line)", value: s.rpc.name, placeholder: "Chrolo", onChange: (v) => {
                            s.rpc.name = v;
                        } }),
                    common.React.createElement(FieldInput, { label: "Application ID (Optional)", value: s.rpc.applicationId, placeholder: "Leave empty for your user ID or spoof ID", onChange: (v) => {
                            s.rpc.applicationId = v;
                        } }),
                    common.React.createElement(FieldInput, { label: "Details (Second Line)", value: s.rpc.details, placeholder: "Preparing for battle", onChange: (v) => {
                            s.rpc.details = v;
                        } }),
                    common.React.createElement(FieldInput, { label: "State (Third Line)", value: s.rpc.state, placeholder: "Level 99", onChange: (v) => {
                            s.rpc.state = v;
                        } }))),
            common.React.createElement(GlassCard, { title: "Platform & App Spoofing", subtitle: "Displays PlayStation 5 (PS5 tag) or Crunchyroll app badges on your RPC.", accent: "#0070D1", accentGlow: "rgba(0, 112, 209, 0.4)" },
                common.React.createElement(ToggleRow, { label: "Enable App / Platform Spoofing", subLabel: "Overrides Application ID & sets platform tag when PlayStation is chosen.", value: s.rpc.spoofEnabled, accent: "#0070D1", onValueChange: (v) => {
                        s.rpc.spoofEnabled = v;
                        if (v && s.rpc.spoofType === "none") {
                            s.rpc.spoofType = "playstation";
                            s.rpc.platform = "ps5";
                        }
                        forceUpdate();
                        if (s.rpc.enabled)
                            void applyRpc();
                    } }),
                common.React.createElement(View, { style: { flexDirection: "row", gap: 9, marginTop: 12, marginBottom: 14 } }, ["playstation", "crunchyroll"].map((key) => {
                    const app = SPOOF_APPS[key];
                    const active = s.rpc.spoofEnabled && s.rpc.spoofType === key;
                    return (common.React.createElement(TouchableOpacity, { key: key, activeOpacity: 0.75, onPress: () => {
                            s.rpc.spoofEnabled = true;
                            s.rpc.spoofType = key;
                            if (key === "playstation")
                                s.rpc.platform = "ps5";
                            else if (s.rpc.platform === "ps5")
                                s.rpc.platform = "";
                            forceUpdate();
                            if (s.rpc.enabled)
                                void applyRpc();
                            toasts.showToast(`Selected ${app.name}`);
                        }, style: {
                            flex: 1,
                            alignItems: "center",
                            paddingVertical: 14,
                            paddingHorizontal: 10,
                            borderRadius: 13,
                            backgroundColor: active ? "#133352" : COLORS.inputBg,
                            borderWidth: 1.5,
                            borderColor: active ? "#0070D1" : COLORS.inputBorder,
                        } },
                        common.React.createElement(Image, { source: { uri: app.icon }, style: { width: 36, height: 36, borderRadius: 9, marginBottom: 7 } }),
                        common.React.createElement(Text, { style: { color: COLORS.text, fontSize: 13, fontWeight: "800" } }, app.name),
                        common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 10, marginTop: 3 } }, key === "playstation" ? "Adds PS5 Tag" : "App Override")));
                })),
                common.React.createElement(ChipRow, { label: "Platform Tag (activity.platform)", options: PLATFORM_TAGS, selected: s.rpc.platform || "", onSelect: (val) => {
                        s.rpc.platform = val;
                        forceUpdate();
                        if (s.rpc.enabled)
                            void applyRpc();
                    } })),
            common.React.createElement(GlassCard, { title: "Game Spoofing", subtitle: "Overrides custom fields above with a native game presence + PS5 tag.", accent: "#FF6B81", accentGlow: "rgba(255, 107, 129, 0.4)" },
                common.React.createElement(ToggleRow, { label: "Enable Game Spoofing", subLabel: s.rpc.gameSpoofing && SPOOF_GAMES[s.rpc.selectedGame]
                        ? `Active: ${SPOOF_GAMES[s.rpc.selectedGame].name}`
                        : "Select a game preset below", value: s.rpc.gameSpoofing, accent: "#FF6B81", onValueChange: (v) => {
                        s.rpc.gameSpoofing = v;
                        if (v)
                            s.rpc.epochGameTimestamp = Date.now();
                        forceUpdate();
                        if (s.rpc.enabled)
                            void applyRpc();
                    } }),
                common.React.createElement(View, { style: {
                        flexDirection: "row",
                        flexWrap: "wrap",
                        gap: 9,
                        marginTop: 12,
                        opacity: s.rpc.gameSpoofing ? 1 : 0.6,
                    } }, Object.entries(SPOOF_GAMES).map(([key, g]) => {
                    const active = s.rpc.selectedGame === key;
                    return (common.React.createElement(TouchableOpacity, { key: key, activeOpacity: 0.75, onPress: () => {
                            s.rpc.gameSpoofing = true;
                            s.rpc.selectedGame = key;
                            s.rpc.epochGameTimestamp = Date.now();
                            forceUpdate();
                            if (s.rpc.enabled)
                                void applyRpc();
                            toasts.showToast(`Game Spoof: ${g.name}`);
                        }, style: {
                            width: "48%",
                            flexDirection: "row",
                            alignItems: "center",
                            padding: 10,
                            borderRadius: 11,
                            backgroundColor: active ? "#3D2129" : COLORS.inputBg,
                            borderWidth: 1.5,
                            borderColor: active ? "#FF6B81" : COLORS.inputBorder,
                        } },
                        common.React.createElement(Image, { source: { uri: g.img }, style: { width: 30, height: 30, borderRadius: 7, marginRight: 9 } }),
                        common.React.createElement(View, { style: { flex: 1 } },
                            common.React.createElement(Text, { numberOfLines: 1, style: { color: COLORS.text, fontSize: 12, fontWeight: "800" } }, g.name),
                            common.React.createElement(Text, { style: { color: COLORS.muted, fontSize: 10 } }, "PS5"))));
                }))),
            common.React.createElement(GlassCard, { title: "Time & Progress Bar (Spotify Style)", accent: "#1DB954", accentGlow: "rgba(29, 185, 84, 0.4)" },
                common.React.createElement(ToggleRow, { label: "Enable Progress Bar", subLabel: "Shows elapsed / total duration progress bar on your activity.", value: s.rpc.enableProgressBar, accent: "#1DB954", onValueChange: (v) => {
                        s.rpc.enableProgressBar = v;
                        forceUpdate();
                    } }),
                common.React.createElement(View, { style: { marginTop: 12 } },
                    common.React.createElement(FieldInput, { label: "Start Elapsed Offset (0 = now)", value: String(s.rpc.startOffsetVal || ""), placeholder: "e.g. 5", keyboardType: "numeric", onChange: (v) => {
                            s.rpc.startOffsetVal = parseInt(v, 10) || 0;
                        } }),
                    common.React.createElement(ChipRow, { label: "Start Unit", options: [
                            { value: "minute", label: "Minutes" },
                            { value: "hour", label: "Hours" },
                            { value: "day", label: "Days" },
                        ], selected: s.rpc.startOffsetUnit, onSelect: (val) => {
                            s.rpc.startOffsetUnit = val;
                            forceUpdate();
                        } }),
                    s.rpc.enableProgressBar && (common.React.createElement(common.React.Fragment, null,
                        common.React.createElement(FieldInput, { label: "Total Duration (End Time)", value: String(s.rpc.endDurationVal || ""), placeholder: "e.g. 10", keyboardType: "numeric", onChange: (v) => {
                                s.rpc.endDurationVal = parseInt(v, 10) || 0;
                            } }),
                        common.React.createElement(ChipRow, { label: "Duration Unit", options: [
                                { value: "minute", label: "Minutes" },
                                { value: "hour", label: "Hours" },
                                { value: "day", label: "Days" },
                            ], selected: s.rpc.endDurationUnit, onSelect: (val) => {
                                s.rpc.endDurationUnit = val;
                                forceUpdate();
                            } }))))),
            common.React.createElement(GlassCard, { title: "Images & Interactive Buttons" },
                common.React.createElement(FieldInput, { label: "Large Image URL or Asset Key", value: s.rpc.largeImage, placeholder: "https://...", onChange: (v) => {
                        s.rpc.largeImage = v;
                    } }),
                common.React.createElement(FieldInput, { label: "Large Image Tooltip", value: s.rpc.largeText, placeholder: "Hover text for large image", onChange: (v) => {
                        s.rpc.largeText = v;
                    } }),
                common.React.createElement(FieldInput, { label: "Small Image URL or Asset Key", value: s.rpc.smallImage, placeholder: "https://...", onChange: (v) => {
                        s.rpc.smallImage = v;
                    } }),
                common.React.createElement(FieldInput, { label: "Small Image Tooltip", value: s.rpc.smallText, placeholder: "Hover text for small image", onChange: (v) => {
                        s.rpc.smallText = v;
                    } }),
                common.React.createElement(FieldInput, { label: "Button 1 Label", value: s.rpc.button1Text, placeholder: "Visit Website", onChange: (v) => {
                        s.rpc.button1Text = v;
                    } }),
                common.React.createElement(FieldInput, { label: "Button 1 URL", value: s.rpc.button1Url, placeholder: "https://...", onChange: (v) => {
                        s.rpc.button1Url = v;
                    } }),
                common.React.createElement(FieldInput, { label: "Button 2 Label", value: s.rpc.button2Text, placeholder: "Join Server", onChange: (v) => {
                        s.rpc.button2Text = v;
                    } }),
                common.React.createElement(FieldInput, { label: "Button 2 URL", value: s.rpc.button2Url, placeholder: "https://...", onChange: (v) => {
                        s.rpc.button2Url = v;
                    } }),
                common.React.createElement(ActionButton, { title: "Apply & Save RPC", color: COLORS.green, glow: COLORS.greenGlow, onPress: () => {
                        s.rpc.enabled = true;
                        startRpcLoop();
                        void applyRpc();
                        forceUpdate();
                        toasts.showToast("RPC applied");
                    } }),
                common.React.createElement(ActionButton, { title: "Clear RPC", color: COLORS.danger, glow: COLORS.dangerGlow, onPress: () => {
                        s.rpc.enabled = false;
                        stopRpcLoop();
                        clearRpc();
                        forceUpdate();
                        toasts.showToast("RPC cleared");
                    } })))),
        tab === "ai" && (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(GlassCard, { title: "AI Section Master Control", subtitle: s.ai.enabled === false
                    ? "Entire AI section is OFF. Auto-replies, /chrolo-ai, and /chrolo-img are paused (saved settings kept)."
                    : "Turn off the entire AI section with one tap without losing your API keys, models, or channels.", accent: s.ai.enabled === false ? COLORS.danger : COLORS.purple },
                common.React.createElement(ToggleRow, { label: "Enable AI Section", subLabel: "Controls all AI message handlers, slash commands, and image generation.", value: s.ai.enabled !== false, accent: COLORS.purple, onValueChange: (v) => {
                        s.ai.enabled = v;
                        if (!v)
                            clearAiBatches();
                        forceUpdate();
                        toasts.showToast(v ? "AI section enabled" : "Entire AI section turned OFF");
                    } }),
                common.React.createElement(ActionButton, { title: s.ai.enabled === false ? "Turn On AI Section" : "Turn Off Entire AI Section", color: s.ai.enabled === false ? COLORS.green : COLORS.danger, onPress: () => {
                        const next = s.ai.enabled === false;
                        s.ai.enabled = next;
                        if (!next)
                            clearAiBatches();
                        forceUpdate();
                        toasts.showToast(next ? "AI section turned ON" : "Entire AI section turned OFF");
                    } })),
            s.ai.enabled !== false && (common.React.createElement(common.React.Fragment, null,
                common.React.createElement(GlassCard, { title: "Fast Model (Primary)", subtitle: "Connect OpenAI, Gemini, Anthropic, Groq, OpenRouter, DeepSeek, Ollama, or any Base URL.", accent: "#A855F7", accentGlow: COLORS.purpleGlow },
                    common.React.createElement(ChipRow, { label: "Provider", options: AI_PROVIDERS.map((p) => ({ value: p.id, label: p.label })), selected: s.ai.fastProvider, onSelect: (val) => {
                            const meta = AI_PROVIDERS.find((p) => p.id === val);
                            s.ai.fastProvider = val;
                            if (meta) {
                                s.ai.fastBaseUrl = meta.defaultBaseUrl;
                                if (meta.defaultModel) {
                                    s.ai.fastModel = meta.defaultModel;
                                }
                            }
                            forceUpdate();
                        } }),
                    common.React.createElement(FieldInput, { label: "Fast Model ID (or provider:model_id)", value: s.ai.fastModel, placeholder: "e.g. gemini-2.5-flash, gpt-4o-mini, deepseek-v4-flash-free", onChange: (v) => {
                            s.ai.fastModel = v;
                        } }),
                    common.React.createElement(FieldInput, { label: "Fast API Key", value: s.ai.fastApiKey, placeholder: "sk-... / AIza... / gsk_... (blank if free/local)", onChange: (v) => {
                            s.ai.fastApiKey = v;
                        } }),
                    common.React.createElement(FieldInput, { label: "Fast Base URL (Optional Override)", value: s.ai.fastBaseUrl, placeholder: "e.g. https://api.openai.com/v1 or http://127.0.0.1:11434/v1", onChange: (v) => {
                            s.ai.fastBaseUrl = v;
                        } }),
                    common.React.createElement(ModelDiscoveryPanel, { tier: "fast", provider: s.ai.fastProvider, baseUrl: s.ai.fastBaseUrl, apiKey: s.ai.fastApiKey, activeModel: s.ai.fastModel, onSelectActive: (modelId) => {
                            s.ai.fastModel = modelId;
                            forceUpdate();
                        }, onAddAllToPool: (modelIds) => appendModelsToPool("fast", modelIds, s.ai.fastProvider, s.ai.fastApiKey, s.ai.fastBaseUrl) }),
                    common.React.createElement(ConnectedModelsPanel, { tier: "fast", models: s.ai.fastModels, onAddCurrent: () => {
                            if (!s.ai.fastModel?.trim()) {
                                toasts.showToast("Enter a Fast Model ID first");
                                return;
                            }
                            const added = appendModelsToPool("fast", [s.ai.fastModel.trim()], s.ai.fastProvider, s.ai.fastApiKey, s.ai.fastBaseUrl);
                            toasts.showToast(added > 0
                                ? `Added ${s.ai.fastModel.trim()} to Fast pool`
                                : "Model already in Fast pool");
                        }, onClearAll: () => {
                            s.ai.fastModels = [];
                            forceUpdate();
                            toasts.showToast("Cleared Fast pool");
                        }, onToggle: (id) => {
                            const target = s.ai.fastModels.find((m) => m.id === id);
                            if (target)
                                target.enabled = !target.enabled;
                            forceUpdate();
                        }, onRemove: (id) => {
                            s.ai.fastModels = s.ai.fastModels.filter((m) => m.id !== id);
                            forceUpdate();
                        }, onTest: (entry) => {
                            setAiTestOut(`Testing ${entry.provider}:${entry.modelId}...`);
                            testModelEntry("fast", entry)
                                .then((res) => {
                                setAiTestOut(res);
                                toasts.showToast("Model OK");
                            })
                                .catch((e) => {
                                const msg = `Error: ${e?.message || e}`;
                                setAiTestOut(msg);
                                toasts.showToast(msg);
                            });
                        } }),
                    common.React.createElement(ActionButton, { title: "Test Fast Model", color: "#A855F7", glow: COLORS.purpleGlow, onPress: () => {
                            setAiTestOut("Testing Fast model...");
                            testAiTier("fast")
                                .then((res) => {
                                setAiTestOut(res);
                                toasts.showToast("Fast model OK");
                            })
                                .catch((e) => {
                                const msg = `Fast error: ${e?.message || e}`;
                                setAiTestOut(msg);
                                toasts.showToast(msg);
                            });
                        } }),
                    aiTestOut ? (common.React.createElement(View, { style: { marginTop: 10 } },
                        common.React.createElement(components.Codeblock, null, aiTestOut))) : null),
                common.React.createElement(GlassCard, { title: "Deep Model & Smart Routing", subtitle: "Optional heavier model for complex prompts, code, !!prefix, or automatic error fallback.", accent: "#EC4899", accentGlow: COLORS.pinkGlow },
                    common.React.createElement(ToggleRow, { label: "Auto Route (Fast \u2194 Deep)", subLabel: "Routes complex/code/!! messages to Deep model automatically when set.", value: s.ai.autoRoute, accent: "#EC4899", onValueChange: (v) => {
                            s.ai.autoRoute = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(ToggleRow, { label: "Fallback on Error", subLabel: "Automatically retries with the alternate model if one provider fails.", value: s.ai.fallbackOnError, accent: "#EC4899", onValueChange: (v) => {
                            s.ai.fallbackOnError = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(ToggleRow, { label: "Free OpenCode Fallback", subLabel: "If Fast & Deep hit 429/quota limits, fall back to free OpenCode model.", value: s.ai.fallbackToFree, accent: "#EC4899", onValueChange: (v) => {
                            s.ai.fallbackToFree = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(ToggleRow, { label: "Show Model Badge in Replies", subLabel: "Appends subtle [fast/deep: provider:model] footer.", value: s.ai.showModelBadge, onValueChange: (v) => {
                            s.ai.showModelBadge = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(View, { style: { marginTop: 12 } },
                        common.React.createElement(ChipRow, { label: "Multi-Model Strategy (when >1 Fast or Deep model connected)", options: [
                                { value: "fallback", label: "Fallback Chain" },
                                { value: "round_robin", label: "Round-Robin" },
                            ], selected: s.ai.multiModelStrategy || "fallback", onSelect: (val) => {
                                s.ai.multiModelStrategy = val;
                                forceUpdate();
                            } }),
                        common.React.createElement(ChipRow, { label: "Deep Provider", options: AI_PROVIDERS.map((p) => ({ value: p.id, label: p.label })), selected: s.ai.deepProvider, onSelect: (val) => {
                                const meta = AI_PROVIDERS.find((p) => p.id === val);
                                s.ai.deepProvider = val;
                                if (meta) {
                                    s.ai.deepBaseUrl = meta.defaultBaseUrl;
                                    if (meta.defaultModel && (!s.ai.deepModel || AI_PROVIDERS.some((p) => p.defaultModel === s.ai.deepModel))) {
                                        s.ai.deepModel = meta.defaultModel;
                                    }
                                }
                                forceUpdate();
                            } }),
                        common.React.createElement(FieldInput, { label: "Deep Model ID (leave blank to disable)", value: s.ai.deepModel, placeholder: "e.g. gpt-4o, claude-sonnet-4-20250514, gemini-2.5-pro", onChange: (v) => {
                                s.ai.deepModel = v;
                            } }),
                        common.React.createElement(FieldInput, { label: "Deep API Key (falls back to Fast API Key if blank)", value: s.ai.deepApiKey, placeholder: "Optional separate API key", onChange: (v) => {
                                s.ai.deepApiKey = v;
                            } }),
                        common.React.createElement(FieldInput, { label: "Deep Base URL (Optional Override)", value: s.ai.deepBaseUrl, placeholder: "Custom Deep endpoint URL", onChange: (v) => {
                                s.ai.deepBaseUrl = v;
                            } }),
                        common.React.createElement(ModelDiscoveryPanel, { tier: "deep", provider: s.ai.deepProvider, baseUrl: s.ai.deepBaseUrl, apiKey: s.ai.deepApiKey || s.ai.fastApiKey, activeModel: s.ai.deepModel, onSelectActive: (modelId) => {
                                s.ai.deepModel = modelId;
                                forceUpdate();
                            }, onAddAllToPool: (modelIds) => appendModelsToPool("deep", modelIds, s.ai.deepProvider, s.ai.deepApiKey, s.ai.deepBaseUrl) }),
                        common.React.createElement(ConnectedModelsPanel, { tier: "deep", models: s.ai.deepModels, onAddCurrent: () => {
                                if (!s.ai.deepModel?.trim()) {
                                    toasts.showToast("Enter a Deep Model ID first");
                                    return;
                                }
                                const added = appendModelsToPool("deep", [s.ai.deepModel.trim()], s.ai.deepProvider, s.ai.deepApiKey, s.ai.deepBaseUrl);
                                toasts.showToast(added > 0
                                    ? `Added ${s.ai.deepModel.trim()} to Deep pool`
                                    : "Model already in Deep pool");
                            }, onClearAll: () => {
                                s.ai.deepModels = [];
                                forceUpdate();
                                toasts.showToast("Cleared Deep pool");
                            }, onToggle: (id) => {
                                const target = s.ai.deepModels.find((m) => m.id === id);
                                if (target)
                                    target.enabled = !target.enabled;
                                forceUpdate();
                            }, onRemove: (id) => {
                                s.ai.deepModels = s.ai.deepModels.filter((m) => m.id !== id);
                                forceUpdate();
                            }, onTest: (entry) => {
                                setAiTestOut(`Testing ${entry.provider}:${entry.modelId}...`);
                                testModelEntry("deep", entry)
                                    .then((res) => {
                                    setAiTestOut(res);
                                    toasts.showToast("Model OK");
                                })
                                    .catch((e) => {
                                    const msg = `Error: ${e?.message || e}`;
                                    setAiTestOut(msg);
                                    toasts.showToast(msg);
                                });
                            } }),
                        common.React.createElement(ActionButton, { title: "Disable Deep Model", color: "#4E5058", glow: "rgba(78, 80, 88, 0.3)", onPress: () => {
                                s.ai.deepModel = "";
                                s.ai.deepBaseUrl = "";
                                forceUpdate();
                                toasts.showToast("Deep model cleared");
                            } }),
                        common.React.createElement(ActionButton, { title: "Test Deep Model", color: "#EC4899", glow: COLORS.pinkGlow, onPress: () => {
                                setAiTestOut("Testing Deep model...");
                                testAiTier("deep")
                                    .then((res) => {
                                    setAiTestOut(res);
                                    toasts.showToast("Deep model OK");
                                })
                                    .catch((e) => {
                                    const msg = `Deep error: ${e?.message || e}`;
                                    setAiTestOut(msg);
                                    toasts.showToast(msg);
                                });
                            } }))),
                common.React.createElement(GlassCard, { title: "AI Tools & Context", subtitle: "Web search, URL reading, vision, reply quotes, and message batching.", accent: "#06B6D4", accentGlow: COLORS.cyanGlow },
                    common.React.createElement(ToggleRow, { label: "Contextual System Prompt", subLabel: "Includes current time, sender name, and server/channel context.", value: s.ai.enableContextualPrompt, accent: "#06B6D4", onValueChange: (v) => {
                            s.ai.enableContextualPrompt = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(ToggleRow, { label: "Reply Quote Context", subLabel: "Feeds the quoted message into the AI when someone replies.", value: s.ai.enableReplyContext, accent: "#06B6D4", onValueChange: (v) => {
                            s.ai.enableReplyContext = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(ToggleRow, { label: "Image Understanding (Vision)", subLabel: "Passes attached images straight to supported models.", value: s.ai.enableVision, accent: "#06B6D4", onValueChange: (v) => {
                            s.ai.enableVision = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(ToggleRow, { label: "Website URL Reader", subLabel: "Fetches and reads web links shared in messages.", value: s.ai.enableWebsiteTools, accent: "#06B6D4", onValueChange: (v) => {
                            s.ai.enableWebsiteTools = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(ToggleRow, { label: "DuckDuckGo Web Search (Free)", subLabel: "Searches DuckDuckGo for current/live questions (no key needed).", value: s.ai.enableDuckDuckGo, accent: "#06B6D4", onValueChange: (v) => {
                            s.ai.enableDuckDuckGo = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(ToggleRow, { label: "Brave Search API", subLabel: "Uses Brave Search instead of DuckDuckGo when API key is set.", value: s.ai.enableBraveSearch, accent: "#06B6D4", onValueChange: (v) => {
                            s.ai.enableBraveSearch = v;
                            forceUpdate();
                        } }),
                    s.ai.enableBraveSearch && (common.React.createElement(View, { style: { marginTop: 10 } },
                        common.React.createElement(FieldInput, { label: "Brave Search API Key", value: s.ai.braveApiKey, placeholder: "BSA...", onChange: (v) => {
                                s.ai.braveApiKey = v;
                            } }))),
                    common.React.createElement(ToggleRow, { label: "Gemini Google Search Grounding", subLabel: "Uses extra Gemini quota (may trigger 429 on free keys; DuckDuckGo search is already built-in).", value: s.ai.geminiSearch, accent: "#06B6D4", onValueChange: (v) => {
                            s.ai.geminiSearch = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(ToggleRow, { label: "Message Batching (Debounce)", subLabel: "Combines rapid consecutive messages from the same user before replying.", value: s.ai.enableBatching, accent: "#06B6D4", onValueChange: (v) => {
                            s.ai.enableBatching = v;
                            forceUpdate();
                        } }),
                    s.ai.enableBatching && (common.React.createElement(View, { style: { marginTop: 10 } },
                        common.React.createElement(FieldInput, { label: "Batch Window (seconds)", value: String(s.ai.batchWindowSec || 4), keyboardType: "numeric", onChange: (v) => {
                                s.ai.batchWindowSec = parseInt(v, 10) || 4;
                            } })))),
                common.React.createElement(GlassCard, { title: "Where AI Replies, Targeting & Image Gen", subtitle: "Configure DM/Server reply modes, detect servers (#general), target channels, and send AI messages or SD3 images.", accent: "#A855F7", accentGlow: COLORS.purpleGlow },
                    common.React.createElement(ChipRow, { label: "Direct Messages (DMs)", options: [
                            { value: "off", label: "Off" },
                            { value: "all", label: "All DMs" },
                            { value: "selected", label: "DM User IDs Only" },
                        ], selected: s.ai.dmMode, onSelect: (val) => {
                            s.ai.dmMode = val;
                            s.ai.global = false;
                            forceUpdate();
                        } }),
                    common.React.createElement(ChipRow, { label: "Group DMs", options: [
                            { value: "off", label: "Off" },
                            { value: "mention", label: "When Mentioned" },
                            { value: "all", label: "All Messages" },
                        ], selected: s.ai.groupDmMode, onSelect: (val) => {
                            s.ai.groupDmMode = val;
                            s.ai.global = false;
                            forceUpdate();
                        } }),
                    common.React.createElement(ChipRow, { label: "Servers", options: [
                            { value: "off", label: "Off" },
                            { value: "mention", label: "When Mentioned" },
                            { value: "selected", label: "Selected IDs (Mention)" },
                            { value: "all", label: "All Messages" },
                        ], selected: s.ai.serverMode, onSelect: (val) => {
                            s.ai.serverMode = val;
                            s.ai.global = false;
                            forceUpdate();
                        } }),
                    s.ai.global && (common.React.createElement(ActionButton, { title: "Disable Legacy Global Mode (Stop Replying Everywhere)", color: COLORS.danger, glow: COLORS.dangerGlow, onPress: () => {
                            s.ai.global = false;
                            forceUpdate();
                            toasts.showToast("Legacy Global AI disabled");
                        } })),
                    common.React.createElement(ServerTargetAndImagePanel, { onAddChannelAlways: (channelId, label) => {
                            if (!s.ai.freeWillChannels.includes(channelId)) {
                                s.ai.freeWillChannels = [...s.ai.freeWillChannels, channelId];
                                forceUpdate();
                                toasts.showToast(`Added ${label} to Always Reply`);
                            }
                            else {
                                toasts.showToast(`${label} already in Always Reply`);
                            }
                        }, onAddChannelMention: (channelId, label) => {
                            if (!s.ai.enabledChannels.includes(channelId)) {
                                s.ai.enabledChannels = [...s.ai.enabledChannels, channelId];
                            }
                            s.ai.serverMode = "selected";
                            s.ai.global = false;
                            forceUpdate();
                            toasts.showToast(`Added ${label} to Mention Reply`);
                        }, onAddServerMention: (guildId, label) => {
                            if (!s.ai.enabledServers.includes(guildId)) {
                                s.ai.enabledServers = [...s.ai.enabledServers, guildId];
                            }
                            s.ai.serverMode = "selected";
                            s.ai.global = false;
                            forceUpdate();
                            toasts.showToast(`Added ${label} to Mention Servers`);
                        } }),
                    common.React.createElement(FieldInput, { label: "Nvidia SD3 API Key (/chrolo-img & Generate Image)", value: s.ai.nvidiaApiKey, placeholder: "nvapi-...", onChange: (v) => {
                            s.ai.nvidiaApiKey = v;
                        } }),
                    common.React.createElement(FieldInput, { label: "Free-Will Channels (Always Reply)", value: s.ai.freeWillChannels.join(", "), placeholder: "Channel IDs...", onChange: (v) => {
                            s.ai.freeWillChannels = parseCsvList(v);
                        } }),
                    common.React.createElement(FieldInput, { label: "Enabled Channels (Mention)", value: s.ai.enabledChannels.join(", "), placeholder: "Channel IDs...", onChange: (v) => {
                            s.ai.enabledChannels = parseCsvList(v);
                        } }),
                    common.React.createElement(FieldInput, { label: "Enabled Servers (Mention)", value: s.ai.enabledServers.join(", "), placeholder: "Guild IDs...", onChange: (v) => {
                            s.ai.enabledServers = parseCsvList(v);
                        } }),
                    common.React.createElement(FieldInput, { label: "DM User IDs", value: s.ai.dmUsers.join(", "), placeholder: "User IDs...", onChange: (v) => {
                            s.ai.dmUsers = parseCsvList(v);
                        } }),
                    common.React.createElement(FieldInput, { label: "Blocked User IDs", value: s.ai.blockedUsers.join(", "), placeholder: "User IDs...", onChange: (v) => {
                            s.ai.blockedUsers = parseCsvList(v);
                        } }),
                    common.React.createElement(ActionButton, { title: "Clear AI Chat History", color: COLORS.danger, glow: COLORS.dangerGlow, onPress: () => {
                            s.ai.history = {};
                            toasts.showToast("AI conversation history cleared");
                        } })),
                common.React.createElement(GlassCard, { title: "AI Persona & Behavior", accent: "#A855F7", accentGlow: COLORS.purpleGlow },
                    common.React.createElement(ToggleRow, { label: "Disable Reply Ping", subLabel: "Send AI responses without replying/pinging the user.", value: s.ai.disablePing, onValueChange: (v) => {
                            s.ai.disablePing = v;
                            forceUpdate();
                        } }),
                    common.React.createElement(View, { style: { marginTop: 12 } },
                        common.React.createElement(FieldInput, { label: "AI Name", value: s.ai.aiName, onChange: (v) => {
                                s.ai.aiName = v;
                            } }),
                        common.React.createElement(FieldInput, { label: "Personality", value: s.ai.personality, multiline: true, onChange: (v) => {
                                s.ai.personality = v;
                            } }),
                        common.React.createElement(FieldInput, { label: "Backstory", value: s.ai.backstory, multiline: true, onChange: (v) => {
                                s.ai.backstory = v;
                            } }),
                        common.React.createElement(FieldInput, { label: "Rules", value: s.ai.rules, multiline: true, onChange: (v) => {
                                s.ai.rules = v;
                            } }),
                        common.React.createElement(FieldInput, { label: "Max History Messages Per User", value: String(s.ai.maxHistory || 10), keyboardType: "numeric", onChange: (v) => {
                                s.ai.maxHistory = parseInt(v, 10) || 10;
                            } }))))))),
        tab === "tools" && (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(GlassCard, { title: "Discord Quest Auto-Completer", subtitle: `Status: ${questRunner.running ? "Running..." : "Idle"} • Supports Video, Mobile Video, Desktop/Xbox/PS Play, Activity & Achievements`, accent: COLORS.green, accentGlow: COLORS.greenGlow },
                common.React.createElement(ActionButton, { title: questRunner.running ? "Quest Runner Active..." : "Start Active Quests", color: COLORS.green, glow: COLORS.greenGlow, onPress: () => {
                        if (!questRunner.running)
                            void questRunner.runAllValid();
                    } }),
                common.React.createElement(ActionButton, { title: "Claim Completed Rewards", color: COLORS.accent, glow: COLORS.accentGlow, onPress: () => {
                        questRunner.claimAllRewards().then((msg) => toasts.showToast(msg));
                    } }),
                common.React.createElement(ActionButton, { title: "Stop Quest Runner", color: COLORS.danger, glow: COLORS.dangerGlow, onPress: () => questRunner.stopAll() }),
                questRunner.logs.length > 0 && (common.React.createElement(View, { style: { marginTop: 12 } },
                    common.React.createElement(components.Codeblock, null, questRunner.logs.slice(0, 12).join("\n"))))),
            common.React.createElement(GlassCard, { title: "Server Cloner", accent: "#F97316", accentGlow: "rgba(249, 115, 22, 0.4)" },
                common.React.createElement(FieldInput, { label: "Source Guild ID", value: cloneSrc, placeholder: "Guild ID to copy from", onChange: setCloneSrc }),
                common.React.createElement(FieldInput, { label: "Target Guild ID", value: cloneDst, placeholder: "Guild ID to overwrite", onChange: setCloneDst }),
                common.React.createElement(ToggleRow, { label: "Delete Existing Target Channels", value: cloneDelCh, onValueChange: setCloneDelCh }),
                common.React.createElement(ToggleRow, { label: "Delete Existing Target Roles", value: cloneDelRoles, onValueChange: setCloneDelRoles }),
                common.React.createElement(ToggleRow, { label: "Clone Emojis", value: cloneEmojis, onValueChange: setCloneEmojis }),
                common.React.createElement(ToggleRow, { label: "Clone Server Name & Icon", value: cloneInfo, onValueChange: setCloneInfo }),
                common.React.createElement(ActionButton, { title: serverCloner.running ? "Cloning in Progress..." : "Start Server Clone", color: "#F97316", glow: "rgba(249, 115, 22, 0.4)", onPress: () => {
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
                common.React.createElement(ActionButton, { title: "Stop Cloner", color: COLORS.danger, glow: COLORS.dangerGlow, onPress: () => serverCloner.stop() }),
                serverCloner.logs.length > 0 && (common.React.createElement(View, { style: { marginTop: 12 } },
                    common.React.createElement(components.Codeblock, null, serverCloner.logs.slice(0, 15).join("\n"))))))),
        tab === "auto" && (common.React.createElement(common.React.Fragment, null,
            common.React.createElement(GlassCard, { title: "Clipboard Snippets (/chrolo-clip)" },
                common.React.createElement(FieldInput, { label: "Trigger Key", value: clipKey, placeholder: "e.g. rules", onChange: setClipKey }),
                common.React.createElement(FieldInput, { label: "Response Text", value: clipVal, placeholder: "Text to send...", multiline: true, onChange: setClipVal }),
                common.React.createElement(ActionButton, { title: "Save Clipboard Snippet", onPress: () => {
                        if (!clipKey.trim() || !clipVal.trim())
                            return;
                        s.clipboard.triggers[clipKey.trim()] = clipVal;
                        setClipKey("");
                        setClipVal("");
                        forceUpdate();
                        toasts.showToast("Snippet saved");
                    } }),
                Object.entries(s.clipboard.triggers).map(([k, v]) => (common.React.createElement(ListItemRow, { key: k, title: k, subtitle: `${String(v).slice(0, 60)} (tap to delete)`, onPress: () => {
                        delete s.clipboard.triggers[k];
                        forceUpdate();
                        toasts.showToast(`Deleted ${k}`);
                    } })))),
            common.React.createElement(GlassCard, { title: "Auto-Reactions", accent: COLORS.amber, accentGlow: COLORS.amberGlow },
                common.React.createElement(ToggleRow, { label: "Global Auto-Reactions", value: s.reactions.global, accent: COLORS.amber, onValueChange: (v) => {
                        s.reactions.global = v;
                        forceUpdate();
                    } }),
                common.React.createElement(View, { style: { marginTop: 12 } },
                    common.React.createElement(FieldInput, { label: "Text Trigger (or User ID)", value: reactTrigger, placeholder: "keyword or user ID", onChange: setReactTrigger }),
                    common.React.createElement(FieldInput, { label: "Emoji (unicode or <:name:id>)", value: reactEmoji, placeholder: "\uD83D\uDD25", onChange: setReactEmoji })),
                common.React.createElement(ActionButton, { title: "Add Text Reaction Trigger", onPress: () => {
                        if (!reactTrigger.trim() || !reactEmoji.trim())
                            return;
                        const list = s.reactions.textTriggers[reactTrigger.trim()] || [];
                        list.push(reactEmoji.trim());
                        s.reactions.textTriggers[reactTrigger.trim()] = list;
                        setReactTrigger("");
                        setReactEmoji("");
                        forceUpdate();
                        toasts.showToast("Added text trigger");
                    } }),
                common.React.createElement(ActionButton, { title: "Add User ID Reaction Trigger", color: "#3B82F6", glow: "rgba(59, 130, 246, 0.4)", onPress: () => {
                        if (!reactTrigger.trim() || !reactEmoji.trim())
                            return;
                        const list = s.reactions.userTriggers[reactTrigger.trim()] || [];
                        list.push(reactEmoji.trim());
                        s.reactions.userTriggers[reactTrigger.trim()] = list;
                        setReactTrigger("");
                        setReactEmoji("");
                        forceUpdate();
                        toasts.showToast("Added user trigger");
                    } }),
                Object.entries(s.reactions.textTriggers).map(([k, list]) => (common.React.createElement(ListItemRow, { key: `txt-${k}`, title: `Text: "${k}"`, subtitle: `${(list || []).join(" ")} (tap to remove)`, onPress: () => {
                        delete s.reactions.textTriggers[k];
                        forceUpdate();
                    } }))),
                Object.entries(s.reactions.userTriggers).map(([k, list]) => (common.React.createElement(ListItemRow, { key: `usr-${k}`, title: `User: ${k}`, subtitle: `${(list || []).join(" ")} (tap to remove)`, onPress: () => {
                        delete s.reactions.userTriggers[k];
                        forceUpdate();
                    } })))),
            common.React.createElement(GlassCard, { title: "Auto-Message Timers" },
                common.React.createElement(FieldInput, { label: "Channel ID", value: autoCh, onChange: setAutoCh }),
                common.React.createElement(FieldInput, { label: "Message", value: autoMsgText, multiline: true, onChange: setAutoMsgText }),
                common.React.createElement(FieldInput, { label: "Interval (minutes)", value: autoInterval, keyboardType: "numeric", onChange: setAutoInterval }),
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
                        forceUpdate();
                        toasts.showToast("Auto-message scheduled");
                    } }),
                s.autoMsg.map((item) => (common.React.createElement(ListItemRow, { key: item.id, title: `#${item.channelId} every ${item.interval} ${item.unit}(s)`, subtitle: `${item.message.slice(0, 50)} (tap to remove)`, onPress: () => {
                        s.autoMsg = s.autoMsg.filter((x) => x.id !== item.id);
                        syncSchedulers();
                        forceUpdate();
                    } })))),
            common.React.createElement(GlassCard, { title: "Channel Mirror" },
                common.React.createElement(FieldInput, { label: "Source Channel ID", value: mirrorSrc, onChange: setMirrorSrc }),
                common.React.createElement(FieldInput, { label: "Target Channel ID (if no webhook)", value: mirrorDst, onChange: setMirrorDst }),
                common.React.createElement(FieldInput, { label: "Webhook URL (optional)", value: mirrorWebhook, onChange: setMirrorWebhook }),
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
                        forceUpdate();
                        toasts.showToast("Mirror added");
                    } }),
                Object.entries(s.mirrors).map(([src, r]) => (common.React.createElement(ListItemRow, { key: src, title: `${src} -> ${r.mode === "webhook" ? "Webhook" : r.targetId}`, subtitle: "Tap to delete mirror", onPress: () => {
                        delete s.mirrors[src];
                        forceUpdate();
                    } })))),
            common.React.createElement(GlassCard, { title: "Text Welcomer" },
                common.React.createElement(FieldInput, { label: "Guild ID", value: welcomeGuild, onChange: setWelcomeGuild }),
                common.React.createElement(FieldInput, { label: "Welcome Channel ID", value: welcomeCh, onChange: setWelcomeCh }),
                common.React.createElement(FieldInput, { label: "Message ({user}, {server}, {count})", value: welcomeText, multiline: true, onChange: setWelcomeText }),
                common.React.createElement(ActionButton, { title: "Save Welcomer", onPress: () => {
                        if (!welcomeGuild.trim() || !welcomeCh.trim())
                            return;
                        s.welcomer[welcomeGuild.trim()] = {
                            channelId: welcomeCh.trim(),
                            textMessage: welcomeText,
                        };
                        forceUpdate();
                        toasts.showToast("Welcomer saved");
                    } }),
                Object.entries(s.welcomer).map(([gid, w]) => (common.React.createElement(ListItemRow, { key: gid, title: `Guild ${gid} -> #${w.channelId}`, subtitle: `${w.textMessage} (tap to remove)`, onPress: () => {
                        delete s.welcomer[gid];
                        forceUpdate();
                    } }))))))));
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
        clearAiBatches();
        questRunner.stopAll();
        serverCloner.stop();
        _vendetta.logger.log("Chrolo Revenge plugin unloaded.");
    },
    settings: Settings,
};exports.default=index;Object.defineProperty(exports,'__esModule',{value:true});return exports;})({},vendetta,vendetta.metro.common,vendetta.metro,vendetta.ui.toasts,vendetta.plugin,vendetta.commands,vendetta.storage,vendetta.ui.components);