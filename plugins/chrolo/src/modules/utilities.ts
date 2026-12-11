import { getStorage } from "../lib/storage";
import { sendChannelMessage } from "../lib/discord";

// Safe recursive-descent math parser (no eval / new Function)
export function evaluateMath(expr: string): number | null {
    const normalized = expr
        .trim()
        .replace(/×/g, "*")
        .replace(/÷/g, "/")
        .replace(/\s+/g, "");

    if (!/^[0-9+\-*/().^%]+$/.test(normalized) || !/[+\-*/^%]/.test(normalized)) {
        return null;
    }

    let pos = 0;

    function parseExpression(): number {
        let value = parseTerm();
        while (pos < normalized.length && (normalized[pos] === "+" || normalized[pos] === "-")) {
            const op = normalized[pos++];
            const right = parseTerm();
            value = op === "+" ? value + right : value - right;
        }
        return value;
    }

    function parseTerm(): number {
        let value = parsePower();
        while (
            pos < normalized.length &&
            (normalized[pos] === "*" || normalized[pos] === "/" || normalized[pos] === "%")
        ) {
            const op = normalized[pos++];
            const right = parsePower();
            if (op === "*") value *= right;
            else if (op === "/") value /= right;
            else value %= right;
        }
        return value;
    }

    function parsePower(): number {
        const base = parseUnary();
        if (pos < normalized.length && normalized[pos] === "^") {
            pos++;
            const exp = parsePower();
            return Math.pow(base, exp);
        }
        return base;
    }

    function parseUnary(): number {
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

    function parsePrimary(): number {
        if (normalized[pos] === "(") {
            pos++;
            const value = parseExpression();
            if (normalized[pos] !== ")") throw new Error("Unmatched parenthesis");
            pos++;
            return value;
        }
        const start = pos;
        let sawDot = false;
        while (
            pos < normalized.length &&
            ((normalized[pos] >= "0" && normalized[pos] <= "9") || (normalized[pos] === "." && !sawDot))
        ) {
            if (normalized[pos] === ".") sawDot = true;
            pos++;
        }
        if (pos === start) throw new Error("Unexpected token");
        return parseFloat(normalized.slice(start, pos));
    }

    try {
        const result = parseExpression();
        if (pos !== normalized.length || !Number.isFinite(result) || Number.isNaN(result)) {
            return null;
        }
        if (result.toString() === expr.trim()) return null;
        return result;
    } catch {
        return null;
    }
}

let cachedUsdRates: Record<string, number> | null = null;
let lastRatesFetch = 0;

async function getUsdRates(): Promise<Record<string, number> | null> {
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
    } catch {
        // ignore network errors
    }
    return cachedUsdRates;
}

async function getBinancePrice(symbol: string): Promise<number | null> {
    try {
        const res = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`);
        const data = await res.json();
        if (data?.price) return parseFloat(data.price);
    } catch {
        // ignore
    }
    return null;
}

async function getValueInUsd(code: string): Promise<number | null> {
    if (code === "USD" || code === "USDT") return 1;
    const rates = await getUsdRates();
    if (rates && rates[code]) return 1 / rates[code];
    return await getBinancePrice(`${code}USDT`);
}

export async function convertCurrency(amount: number, fromCode: string, toCode: string): Promise<string | null> {
    const from = fromCode.toUpperCase();
    const to = toCode.toUpperCase();
    if (from === to) return null;

    const [fromVal, toVal] = await Promise.all([getValueInUsd(from), getValueInUsd(to)]);
    if (fromVal === null || toVal === null || toVal === 0) return null;

    const converted = (amount * fromVal) / toVal;
    const formatted =
        converted < 0.01 ? converted.toPrecision(4) : converted.toLocaleString("en-US", { maximumFractionDigits: 4 });
    return `${amount} ${from} = **${formatted} ${to}**`;
}

export async function lookupIp(query: string): Promise<string> {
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

export function extractInstagramFix(content: string): string | null {
    if (!content.includes("instagram.com")) return null;
    if (content.includes("kkinstagram.com") || content.includes("ddinstagram.com")) return null;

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

export function extractYouTubeFix(content: string): string | null {
    if (!content.includes("youtube.com") && !content.includes("youtu.be")) return null;
    if (content.includes("koutube.com")) return null;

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

const NEKOBOT_ENDPOINT_MAP: Record<string, string> = {
    anal: "hanal",
    boobs: "hboobs",
};

export const WAIFU_ACTIONS = [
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
] as const;

export async function fetchWaifuMedia(action: string, isNsfwChannel: boolean): Promise<string | null> {
    const cfg = WAIFU_ACTIONS.find((a) => a.name === action.toLowerCase());
    if (!cfg) return null;

    if (cfg.type === "nsfw") {
        if (!isNsfwChannel) return null;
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

export async function handleChatUtilities(message: any, channelId: string, prefix: string): Promise<boolean> {
    const content = (message.content || "").trim();
    if (!content || content.startsWith(prefix)) return false;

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
}
