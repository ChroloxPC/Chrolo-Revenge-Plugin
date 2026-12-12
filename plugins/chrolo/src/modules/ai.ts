import { logger } from "@vendetta";
import { showToast } from "@vendetta/ui/toasts";
import { AiModelEndpoint, AiProviderId, getStorage } from "../lib/storage";
import { getChannelStore, getCurrentUserId, getGuildStore, getRestAPI, sendChannelImage, sendChannelMessage, sendTyping } from "../lib/discord";

const IGNORED_TYPES = new Set([1, 2, 3, 4, 5, 6]);

export const AI_PROVIDERS: Array<{
    id: AiProviderId;
    label: string;
    defaultBaseUrl: string;
    defaultModel: string;
}> = [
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

const PROVIDER_IDS = new Set<string>(AI_PROVIDERS.map((p) => p.id));

interface ResolvedModelSpec {
    tier: "fast" | "deep";
    provider: AiProviderId;
    modelId: string;
    apiKey: string;
    baseUrl: string;
}

export interface AiRequestOptions {
    forceDeep?: boolean;
    forceWebSearch?: boolean;
    imageUrls?: string[];
    replyContext?: string;
    senderName?: string;
    locationLabel?: string;
    tierOverride?: "fast" | "deep";
}

export interface AiReplyResult {
    text: string;
    tier: "fast" | "deep";
    modelLabel: string;
    usedFallback: boolean;
}

function getProviderMeta(id: AiProviderId) {
    return AI_PROVIDERS.find((p) => p.id === id) || AI_PROVIDERS[0];
}

function sanitizeApiKey(raw?: string): string {
    let key = String(raw || "").trim();
    if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
        key = key.slice(1, -1).trim();
    }
    return key.replace(/^bearer\s+/i, "").trim();
}

function resolveKeyForProvider(tier: "fast" | "deep", provider: AiProviderId, explicitKey?: string): string {
    const direct = sanitizeApiKey(explicitKey);
    if (direct) return direct;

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

function buildModelSpec(
    tier: "fast" | "deep",
    rawProvider: AiProviderId,
    rawModel: string,
    rawKey: string,
    rawBase: string
): ResolvedModelSpec | null {
    const cfg = getStorage().ai;
    const trimmedModel = rawModel.trim();
    if (!trimmedModel && tier === "deep") return null;

    // Support "provider:model_id" prefix (e.g. "google:gemini-2.5-flash")
    let provider: AiProviderId = rawProvider || "opencode";
    let modelId = trimmedModel;
    const colonIdx = trimmedModel.indexOf(":");
    if (colonIdx > 0) {
        const prefix = trimmedModel.slice(0, colonIdx).toLowerCase();
        if (PROVIDER_IDS.has(prefix)) {
            provider = prefix as AiProviderId;
            modelId = trimmedModel.slice(colonIdx + 1).trim();
        }
    }

    const meta = getProviderMeta(provider);
    let baseUrl = rawBase.trim() || meta.defaultBaseUrl;
    if (!rawBase.trim() && tier === "fast" && provider === "opencode" && cfg.endpoint) {
        baseUrl = cfg.endpoint.replace(/\/chat\/completions\/?$/i, "");
    }

    if (!modelId) modelId = meta.defaultModel;
    if (!modelId) return null;

    return {
        tier,
        provider,
        modelId,
        apiKey: resolveKeyForProvider(tier, provider, rawKey),
        baseUrl: baseUrl.replace(/\/+$/, ""),
    };
}

const rrIndex: Record<"fast" | "deep", number> = { fast: 0, deep: 0 };

function resolveTierSpecs(tier: "fast" | "deep", rotate = false): ResolvedModelSpec[] {
    const cfg = getStorage().ai;
    const nativeProvider: AiProviderId = tier === "fast" ? cfg.fastProvider : cfg.deepProvider;
    const nativeSpecs: ResolvedModelSpec[] = [];
    const otherSpecs: ResolvedModelSpec[] = [];
    const seen = new Set<string>();

    const pushUnique = (spec: ResolvedModelSpec | null) => {
        if (!spec) return;
        const key = `${spec.provider}|${spec.modelId}|${spec.baseUrl}|${spec.apiKey}`;
        if (!seen.has(key)) {
            seen.add(key);
            if (spec.provider === nativeProvider) {
                nativeSpecs.push(spec);
            } else {
                otherSpecs.push(spec);
            }
        }
    };

    const primary = buildModelSpec(
        tier,
        nativeProvider,
        tier === "fast" ? cfg.fastModel || cfg.model : cfg.deepModel || "",
        tier === "fast" ? cfg.fastApiKey : cfg.deepApiKey,
        tier === "fast" ? cfg.fastBaseUrl || "" : cfg.deepBaseUrl || ""
    );
    pushUnique(primary);

    const pool = tier === "fast" ? cfg.fastModels : cfg.deepModels;
    if (Array.isArray(pool)) {
        for (const item of pool) {
            if (!item || !item.enabled) continue;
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

function isChatCapableModelId(id: string): boolean {
    const lower = id.toLowerCase();
    return !/(embedding|embed-|embed\b|whisper|tts|dall-e|moderation|imagen|veo-|aqa|realtime|transcribe|robotics|computer-use|rerank|guard|safety|shield|retriever|nemoretriever|ocr|parakeet|canary|riva|bge-|e5-|gliner|video-detector|nvclip|decider|ising-calibration|topic-control|content-safety|translate-)/.test(
        lower
    );
}

export function pickPreferredModel(tier: "fast" | "deep", modelIds: string[]): string {
    if (modelIds.length === 0) return "";
    const fastRe = /(flash|mini|nano|haiku|8b|7b|3b|lite|instant|fast|deepseek-v4-flash|gpt-4o-mini)/i;
    const deepRe = /(pro|opus|sonnet|70b|72b|405b|r1|reasoning|deepseek-r1|gpt-4o(?!-mini)|o3|o1)/i;
    const re = tier === "fast" ? fastRe : deepRe;
    return modelIds.find((id) => re.test(id)) || modelIds[0];
}

export async function discoverModels(
    provider: AiProviderId,
    rawBaseUrl: string,
    rawApiKey: string
): Promise<string[]> {
    const meta = getProviderMeta(provider);
    const baseUrl = (rawBaseUrl.trim() || meta.defaultBaseUrl)
        .replace(/\/chat\/completions\/?$/i, "")
        .replace(/\/+$/, "");
    const apiKey = sanitizeApiKey(rawApiKey);

    if (!baseUrl) {
        throw new Error(`Enter a Base URL for ${meta.label} first.`);
    }

    const finalize = (rawList: string[]): string[] => {
        const unique = Array.from(new Set(rawList.filter(Boolean))).sort();
        const chatOnly = unique.filter(isChatCapableModelId);
        return chatOnly.length > 0 ? chatOnly : unique;
    };

    // 1. Google Gemini native model list
    if (provider === "google" && baseUrl.includes("generativelanguage.googleapis.com") && !baseUrl.includes("/openai")) {
        if (!apiKey) throw new Error("Enter your Gemini API Key first to discover models.");
        const res = await fetchWithTimeout(
            `${baseUrl}/models?key=${encodeURIComponent(apiKey)}`,
            { headers: { Accept: "application/json" } },
            8000
        );
        if (!res.ok) {
            const err = await res.text().catch(() => "");
            throw new Error(formatApiError("Gemini", res.status, err));
        }
        const data = await res.json();
        const models: any[] = Array.isArray(data?.models) ? data.models : [];
        return finalize(
            models
                .filter((m) => {
                    const methods: string[] = m?.supportedGenerationMethods || [];
                    return methods.length === 0 || methods.includes("generateContent");
                })
                .map((m) => String(m?.name || "").replace(/^models\//i, ""))
        );
    }

    // 2. Anthropic native model list
    if (provider === "anthropic" && baseUrl.includes("api.anthropic.com")) {
        if (!apiKey) throw new Error("Enter your Anthropic API Key first to discover models.");
        const res = await fetchWithTimeout(
            `${baseUrl}/models`,
            {
                headers: {
                    Accept: "application/json",
                    "x-api-key": apiKey,
                    "anthropic-version": "2023-06-01",
                },
            },
            8000
        );
        if (!res.ok) {
            const err = await res.text().catch(() => "");
            throw new Error(formatApiError("Anthropic", res.status, err));
        }
        const data = await res.json();
        const list: any[] = Array.isArray(data?.data) ? data.data : [];
        return finalize(list.map((m) => String(m?.id || "")));
    }

    // 3. OpenAI-compatible /models (with Ollama /api/tags fallback)
    const headers: Record<string, string> = { Accept: "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const modelsUrl = baseUrl.endsWith("/models") ? baseUrl : `${baseUrl}/models`;
    const res = await fetchWithTimeout(modelsUrl, { headers }, 8000);

    if (res.ok) {
        const data = await res.json().catch(() => null);
        const arr: any[] = Array.isArray(data?.data)
            ? data.data
            : Array.isArray(data?.models)
              ? data.models
              : Array.isArray(data)
                ? data
                : [];
        const ids = finalize(arr.map((m) => String(m?.id || m?.name || m || "")));
        if (ids.length > 0) return ids;
    }

    // Ollama fallback (/api/tags)
    if (provider === "ollama" || baseUrl.includes(":11434")) {
        const root = baseUrl.replace(/\/v1$/i, "");
        const tagRes = await fetchWithTimeout(`${root}/api/tags`, { headers }, 5000);
        if (tagRes.ok) {
            const tagData = await tagRes.json().catch(() => null);
            const models: any[] = Array.isArray(tagData?.models) ? tagData.models : [];
            const names = finalize(models.map((m) => String(m?.name || "")));
            if (names.length > 0) return names;
        }
    }

    const errText = await res.text().catch(() => "");
    throw new Error(formatApiError(provider, res.status, errText || "No models returned."));
}

function classifyComplexity(content: string, historyLen: number): "fast" | "deep" {
    const text = content.trim();
    if (text.startsWith("!!")) return "deep";

    let score = 0;
    if (text.length > 220) score += 2;
    if (text.length > 500) score += 2;
    if (/```[\s\S]+```/.test(text)) score += 3;
    if (/\b(explain|analyze|compare|architecture|debug|refactor|prove|algorithm|optimize|step[- ]by[- ]step|why does)\b/i.test(text)) {
        score += 2;
    }
    if ((text.match(/\?/g) || []).length >= 2) score += 1;
    if (historyLen >= 6 && text.length > 120) score += 1;

    return score >= 3 ? "deep" : "fast";
}

function needsWebSearch(text: string): boolean {
    return /\b(latest|today|current|news|price of|weather|score|who won|2025|2026|release date|search|look up|what happened)\b/i.test(
        text
    );
}

function extractUrls(text: string): string[] {
    const matches = text.match(/https?:\/\/[^\s<>)\]]+/gi) || [];
    return Array.from(new Set(matches)).slice(0, 2);
}

function stripHtml(html: string): string {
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

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 5000): Promise<Response> {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
        return await fetch(url, controller ? { ...init, signal: controller.signal } : init);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function fetchWebsiteSnippets(urls: string[]): Promise<string> {
    const results = await Promise.all(
        urls.map(async (url) => {
            try {
                const res = await fetchWithTimeout(
                    url,
                    { headers: { Accept: "text/html,application/json,text/plain" } },
                    2500
                );
                if (!res.ok) return "";
                const raw = await res.text();
                const clean = stripHtml(raw).slice(0, 3000);
                return clean ? `[URL Content: ${url}]\n${clean}` : "";
            } catch {
                return "";
            }
        })
    );
    return results.filter(Boolean).join("\n\n");
}

async function searchDuckDuckGo(query: string): Promise<string> {
    try {
        const cleanQuery = query.replace(/^!!\s*/, "").slice(0, 220);
        const [instantRes, htmlRes] = await Promise.all([
            fetchWithTimeout(
                `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`,
                {},
                2500
            ).catch(() => null),
            fetchWithTimeout(
                `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`,
                {},
                2500
            ).catch(() => null),
        ]);

        if (instantRes?.ok) {
            const data = await instantRes.json().catch(() => null);
            const snippets: string[] = [];
            if (data?.AbstractText) snippets.push(`Summary: ${data.AbstractText} (${data.AbstractURL || ""})`);
            if (Array.isArray(data?.RelatedTopics)) {
                for (const item of data.RelatedTopics.slice(0, 4)) {
                    if (item?.Text) snippets.push(`- ${item.Text}`);
                }
            }
            if (snippets.length > 0) {
                return `[DuckDuckGo Search]\n${snippets.join("\n")}`;
            }
        }

        if (!htmlRes?.ok) return "";
        const html = await htmlRes.text();
        const matches = [...html.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)]
            .slice(0, 4)
            .map((m) => `- ${stripHtml(m[1])}`)
            .filter((s) => s.length > 4);
        return matches.length ? `[DuckDuckGo Web Results]\n${matches.join("\n")}` : "";
    } catch {
        return "";
    }
}

async function searchBrave(query: string, apiKey: string): Promise<string> {
    if (!apiKey) return "";
    try {
        const cleanQuery = query.replace(/^!!\s*/, "").slice(0, 220);
        const res = await fetchWithTimeout(
            `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(cleanQuery)}&count=5`,
            {
                headers: {
                    Accept: "application/json",
                    "X-Subscription-Token": apiKey,
                },
            },
            2500
        );
        if (!res.ok) return "";
        const data = await res.json();
        const results = (data?.web?.results || [])
            .slice(0, 5)
            .map((r: any) => `- ${r.title}: ${r.description} (${r.url})`);
        return results.length ? `[Brave Search Results]\n${results.join("\n")}` : "";
    } catch {
        return "";
    }
}

async function fetchImageAsBase64(url: string): Promise<{ mimeType: string; data: string } | null> {
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        const mimeType = blob.type || "image/png";
        const dataUrl: string | null = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
        if (!dataUrl) return null;
        const comma = dataUrl.indexOf(",");
        return comma >= 0 ? { mimeType, data: dataUrl.slice(comma + 1) } : null;
    } catch {
        return null;
    }
}

function normalizeOpenAiEndpoint(rawBaseUrl: string): string {
    const clean = rawBaseUrl.trim().replace(/\/+$/, "");
    if (!clean) return "";
    if (/\/chat\/completions$/i.test(clean)) return clean;
    if (/:11434$/i.test(clean)) return `${clean}/v1/chat/completions`;
    return `${clean}/chat/completions`;
}

function formatApiError(provider: string, status: number, rawText: string): string {
    try {
        const parsed = JSON.parse(rawText);
        const msg = parsed?.error?.message || parsed?.message;
        if (msg) return `${provider} ${status}: ${String(msg).slice(0, 160)}`;
    } catch {
        // plain text
    }
    return `${provider} HTTP ${status}: ${rawText.slice(0, 140)}`;
}

async function invokeGemini(
    spec: ResolvedModelSpec,
    systemPrompt: string,
    history: Array<{ role: "user" | "assistant"; content: string }>,
    userPrompt: string,
    imageUrls: string[],
    enableSearch: boolean
): Promise<string> {
    if (!spec.apiKey) {
        throw new Error(`API key is required for Google Gemini (${spec.tier}).`);
    }
    const modelName = spec.modelId.replace(/^models\//i, "");
    const endpoint = `${spec.baseUrl}/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(spec.apiKey)}`;
    const contents: any[] = [];
    for (const m of history) {
        if (!m?.content) continue;
        const role = m.role === "assistant" ? "model" : "user";
        if (contents.length === 0 && role !== "user") continue;
        if (contents.length > 0 && contents[contents.length - 1].role === role) {
            contents[contents.length - 1].parts[0].text += `\n${m.content}`;
        } else {
            contents.push({ role, parts: [{ text: m.content }] });
        }
    }
    if (contents.length > 0 && contents[contents.length - 1].role === "user") {
        contents.pop();
    }

    const userParts: any[] = [{ text: userPrompt }];
    for (const url of imageUrls.slice(0, 3)) {
        const b64 = await fetchImageAsBase64(url);
        if (b64) {
            userParts.push({ inlineData: { mimeType: b64.mimeType, data: b64.data } });
        }
    }
    contents.push({ role: "user", parts: userParts });

    const useGrounding = enableSearch && !modelName.toLowerCase().includes("gemma");
    const disableFastThinking =
        spec.tier === "fast" &&
        modelName.toLowerCase().includes("flash") &&
        !modelName.toLowerCase().includes("pro");

    const buildBody = (withTools: boolean, withFastThinkingOff: boolean): Record<string, any> => {
        const generationConfig: Record<string, any> = {
            temperature: 0.9,
            maxOutputTokens: spec.tier === "fast" ? 1024 : 4096,
        };
        if (withFastThinkingOff) {
            generationConfig.thinkingConfig = { thinkingBudget: 0 };
        }
        const body: Record<string, any> = {
            system_instruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig,
        };
        if (withTools) {
            body.tools = [{ google_search: {} }];
        }
        return body;
    };

    let res = await fetchWithTimeout(
        endpoint,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(buildBody(useGrounding, disableFastThinking)),
        },
        15000
    );

    // Retry cleanly if grounding or thinkingConfig isn't supported by the target Gemini model
    if (!res.ok && (res.status === 400 || res.status === 429) && (useGrounding || disableFastThinking)) {
        const errText = await res.text().catch(() => "");
        if (res.status === 429 || /tool|search|grounding|thinking/i.test(errText)) {
            const nextTools = useGrounding && !(res.status === 429 || /tool|search|grounding/i.test(errText));
            const nextThinkOff = disableFastThinking && !/thinking/i.test(errText);
            res = await fetchWithTimeout(
                endpoint,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(buildBody(nextTools, nextThinkOff)),
                },
                15000
            );
        } else {
            throw new Error(formatApiError("Gemini", res.status, errText));
        }
    }

    if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(formatApiError("Gemini", res.status, err));
    }
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    return parts.map((p: any) => p.text || "").join("").trim();
}

async function invokeAnthropic(
    spec: ResolvedModelSpec,
    systemPrompt: string,
    history: Array<{ role: "user" | "assistant"; content: string }>,
    userPrompt: string,
    imageUrls: string[]
): Promise<string> {
    if (!spec.apiKey) {
        throw new Error(`API key is required for Anthropic (${spec.tier}).`);
    }
    const endpoint = spec.baseUrl.endsWith("/messages") ? spec.baseUrl : `${spec.baseUrl}/messages`;
    const messages: any[] = history.map((m) => ({
        role: m.role,
        content: m.content,
    }));

    const userContent: any[] = [{ type: "text", text: userPrompt }];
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

    const res = await fetchWithTimeout(
        endpoint,
        {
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
        },
        15000
    );

    if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(formatApiError("Anthropic", res.status, err));
    }
    const data = await res.json();
    const blocks = Array.isArray(data?.content) ? data.content : [];
    return blocks
        .filter((b: any) => b?.type === "text")
        .map((b: any) => b.text)
        .join("\n")
        .trim();
}

async function invokeOpenAiCompat(
    spec: ResolvedModelSpec,
    systemPrompt: string,
    history: Array<{ role: "user" | "assistant"; content: string }>,
    userPrompt: string,
    imageUrls: string[]
): Promise<string> {
    const endpoint = normalizeOpenAiEndpoint(spec.baseUrl);
    if (!endpoint) {
        throw new Error(`Base URL is missing for provider "${spec.provider}".`);
    }

    const userMsgContent: any =
        imageUrls.length > 0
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

    const headers: Record<string, string> = {
        Accept: "application/json",
        "Content-Type": "application/json",
    };
    if (spec.apiKey) {
        headers.Authorization = `Bearer ${spec.apiKey}`;
    }

    const res = await fetchWithTimeout(
        endpoint,
        {
            method: "POST",
            headers,
            body: JSON.stringify({
                model: spec.modelId,
                messages,
                temperature: 0.9,
                max_tokens: spec.tier === "fast" ? 1024 : 4096,
            }),
        },
        15000
    );

    if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(formatApiError(spec.provider, res.status, err));
    }
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content || "";
    return raw.replace(/<think>[\s\S]*?(?:<\/think>|$)\s*/gi, "").trim();
}

async function callSpec(
    spec: ResolvedModelSpec,
    systemPrompt: string,
    history: Array<{ role: "user" | "assistant"; content: string }>,
    userPrompt: string,
    imageUrls: string[],
    geminiSearch: boolean
): Promise<string> {
    if (spec.provider === "google" && spec.baseUrl.includes("generativelanguage.googleapis.com") && !spec.baseUrl.includes("/openai")) {
        return invokeGemini(spec, systemPrompt, history, userPrompt, imageUrls, geminiSearch);
    }
    if (spec.provider === "anthropic" && spec.baseUrl.includes("api.anthropic.com")) {
        return invokeAnthropic(spec, systemPrompt, history, userPrompt, imageUrls);
    }
    return invokeOpenAiCompat(spec, systemPrompt, history, userPrompt, imageUrls);
}

export async function generateAiReplyDetailed(
    userId: string,
    rawPrompt: string,
    options: AiRequestOptions = {}
): Promise<AiReplyResult> {
    const cfg = getStorage().ai;
    const history = cfg.history?.[userId] ?? [];

    const fastSpecs = resolveTierSpecs("fast", true);
    const deepSpecs = resolveTierSpecs("deep", true);
    if (fastSpecs.length === 0 && deepSpecs.length === 0) {
        throw new Error("No AI model configured.");
    }

    let chosenTier: "fast" | "deep" = "fast";
    if (options.tierOverride) {
        chosenTier = options.tierOverride;
    } else if (
        deepSpecs.length > 0 &&
        (options.forceDeep ||
            rawPrompt.trim().startsWith("!!") ||
            (cfg.autoRoute && classifyComplexity(rawPrompt, history.length) === "deep"))
    ) {
        chosenTier = "deep";
    }
    if (chosenTier === "deep" && deepSpecs.length === 0) chosenTier = "fast";
    if (chosenTier === "fast" && fastSpecs.length === 0) chosenTier = "deep";

    const primaryQueue = chosenTier === "deep" ? deepSpecs : fastSpecs;
    const secondaryQueue = chosenTier === "deep" ? fastSpecs : deepSpecs;

    const cleanPrompt = rawPrompt.trim().replace(/^!!\s*/, "");

    // Gather tool & context enrichments concurrently
    const extraContext: string[] = [];
    if (options.replyContext) {
        extraContext.push(options.replyContext);
    }
    const urls = cfg.enableWebsiteTools ? extractUrls(cleanPrompt) : [];
    const shouldSearch =
        Boolean(options.forceWebSearch) ||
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
    if (siteText) extraContext.push(siteText);
    if (searchText) extraContext.push(searchText);

    const systemLines = [
        `Name: ${cfg.aiName}`,
        `Backstory: ${cfg.backstory}`,
        `Personality: ${cfg.personality}`,
        `Rules: ${cfg.rules}`,
    ];
    if (cfg.enableContextualPrompt) {
        systemLines.push(
            `Current Time: ${new Date().toLocaleString()}`,
            options.senderName ? `Talking to: ${options.senderName}` : "",
            options.locationLabel ? `Location: ${options.locationLabel}` : ""
        );
    }
    const systemPrompt = systemLines.filter(Boolean).join("\n");

    const finalUserPrompt =
        extraContext.length > 0 ? `${extraContext.join("\n\n")}\n\n[User Message]\n${cleanPrompt}` : cleanPrompt;
    const imageUrls = cfg.enableVision ? options.imageUrls || [] : [];

    let text = "";
    let usedSpec = primaryQueue[0];
    let usedFallback = false;
    let firstError: any = null;
    let lastError: any = null;
    let succeeded = false;

    for (let i = 0; i < primaryQueue.length; i++) {
        const candidate = primaryQueue[i];
        try {
            text = await callSpec(candidate, systemPrompt, history, finalUserPrompt, imageUrls, cfg.geminiSearch);
            usedSpec = candidate;
            usedFallback = i > 0;
            succeeded = true;
            break;
        } catch (err) {
            if (isModelGoneError(err)) disableDeadModel(candidate);
            if (!firstError) firstError = err;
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
            } catch (err) {
                if (isModelGoneError(err)) disableDeadModel(candidate);
                if (!firstError) firstError = err;
                lastError = err;
            }
        }
    }

    if (!succeeded && cfg.fallbackToFree && primaryQueue[0]?.provider !== "opencode") {
        const freeSpec: ResolvedModelSpec = {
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
            showToast(`Primary AI failed (${String((firstError || lastError)?.message || "").slice(0, 45)}), used free fallback`);
        } catch {
            throw firstError || lastError;
        }
    }

    if (!succeeded) {
        throw firstError || lastError || new Error("All AI models failed.");
    }

    if (!text) text = "what you mean?";

    if (!cfg.history || typeof cfg.history !== "object") cfg.history = {};
    const limit = Math.max(2, Math.min(30, cfg.maxHistory || 10));
    const nextHistory = [
        ...history,
        { role: "user" as const, content: cleanPrompt },
        { role: "assistant" as const, content: text },
    ];
    cfg.history[userId] = nextHistory.slice(-limit);

    return {
        text,
        tier: usedSpec.tier,
        modelLabel: `${usedSpec.provider}:${usedSpec.modelId}`,
        usedFallback,
    };
}

export async function generateAiReply(userId: string, prompt: string, options: AiRequestOptions = {}): Promise<string> {
    const res = await generateAiReplyDetailed(userId, prompt, options);
    const cfg = getStorage().ai;
    if (cfg.showModelBadge) {
        return `${res.text}\n-# [${res.tier}${res.usedFallback ? " fallback" : ""}: ${res.modelLabel}]`;
    }
    return res.text;
}

export async function testModelEntry(
    tier: "fast" | "deep",
    entry: Pick<AiModelEndpoint, "provider" | "modelId" | "apiKey" | "baseUrl">
): Promise<string> {
    const start = Date.now();
    const spec = buildModelSpec(tier, entry.provider, entry.modelId, entry.apiKey || "", entry.baseUrl || "");
    if (!spec) {
        throw new Error(`Invalid ${tier} model entry.`);
    }
    const reply = await callSpec(
        spec,
        "Reply briefly with 'OK' and your model name.",
        [],
        "Say OK to confirm connection.",
        [],
        false
    );
    const ms = Date.now() - start;
    return `${spec.provider}:${spec.modelId} (${ms}ms): ${(reply || "OK").slice(0, 120)}`;
}

function disableDeadModel(spec: ResolvedModelSpec): void {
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

function isModelGoneError(err: any): boolean {
    const msg = String(err?.message || err || "");
    return /\b(410|404)\b|end of life|deprecated|does not exist|not found/i.test(msg);
}

export async function testAiTier(tier: "fast" | "deep"): Promise<string> {
    const cfg = getStorage().ai;
    const nativeProvider: AiProviderId = tier === "fast" ? cfg.fastProvider : cfg.deepProvider;
    const tierSpecs = resolveTierSpecs(tier, false);
    const nativeSpecs = tierSpecs.filter((s) => s.provider === nativeProvider);
    const otherTierPoolSpecs = tierSpecs.filter((s) => s.provider !== nativeProvider);

    // Build ordered fallback queue: other providers in same tier -> other tier (when fallbackOnError) -> free OpenCode
    const fallbackSpecs: ResolvedModelSpec[] = [...otherTierPoolSpecs];
    const seen = new Set(tierSpecs.map((s) => `${s.provider}|${s.modelId}|${s.baseUrl}|${s.apiKey}`));
    const pushFallback = (spec: ResolvedModelSpec) => {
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
        throw new Error(
            tier === "deep"
                ? "Deep Model ID is empty. Pick a Deep provider, discover models, or add one to the Deep pool."
                : "Fast Model ID is empty. Pick a Fast provider or enter a Fast Model ID."
        );
    }

    const nativeErrors: string[] = [];
    const skippedDead: string[] = [];

    // 1. Test all native-provider models first
    for (const spec of nativeSpecs) {
        const start = Date.now();
        try {
            const reply = await callSpec(
                spec,
                "Reply briefly with 'OK' and your model name.",
                [],
                "Say OK to confirm connection.",
                [],
                false
            );
            const ms = Date.now() - start;
            if (skippedDead.length > 0) {
                if (tier === "fast" && skippedDead.includes(cfg.fastModel)) {
                    cfg.fastModel = spec.modelId;
                    cfg.fastBaseUrl = spec.baseUrl;
                } else if (tier === "deep" && skippedDead.includes(cfg.deepModel)) {
                    cfg.deepModel = spec.modelId;
                    cfg.deepBaseUrl = spec.baseUrl;
                }
            }
            const note = skippedDead.length > 0 ? ` (skipped ${skippedDead.length} dead/EOL)` : "";
            return `${spec.provider}:${spec.modelId} (${ms}ms)${note}: ${(reply || "OK").slice(0, 110)}`;
        } catch (err: any) {
            const errMsg = String(err?.message || err);
            nativeErrors.push(`${spec.provider}:${spec.modelId} → ${errMsg}`);
            if (isModelGoneError(err)) {
                skippedDead.push(spec.modelId);
                disableDeadModel(spec);
            }
        }
    }

    // 2. Native failed -> fall back to other pool models / other tier / free OpenCode
    const fallbackErrors: string[] = [];
    for (const spec of fallbackSpecs) {
        const start = Date.now();
        try {
            const reply = await callSpec(
                spec,
                "Reply briefly with 'OK' and your model name.",
                [],
                "Say OK to confirm connection.",
                [],
                false
            );
            const ms = Date.now() - start;
            const nativeSummary = nativeErrors.length > 0 ? `Native failed:\n• ${nativeErrors.slice(0, 2).join("\n• ")}\n` : "";
            return `${nativeSummary}Fallback OK → ${spec.provider}:${spec.modelId} (${ms}ms): ${(reply || "OK").slice(0, 100)}`;
        } catch (err: any) {
            const errMsg = String(err?.message || err);
            fallbackErrors.push(`${spec.provider}:${spec.modelId} → ${errMsg}`);
            if (isModelGoneError(err)) {
                disableDeadModel(spec);
            }
        }
    }

    const lines: string[] = [];
    if (nativeErrors.length > 0) lines.push(nativeErrors[0]);
    if (fallbackErrors.length > 0 && fallbackErrors[0] !== nativeErrors[0]) {
        lines.push(`Fallback: ${fallbackErrors[0]}`);
    }
    throw new Error(lines.join(" | ") || `All ${tier} models failed.`);
}

export function extractImageGenerationPrompt(rawText: string): string | null {
    let text = String(rawText || "")
        .replace(/<@!?\d+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    if (!text || text.startsWith("!!")) return null;

    // Strip common conversational prefixes (no command prefix needed)
    text = text
        .replace(/^(?:(?:hey|hi|yo|ok|okay|bro|chrolo)[,:\s]+)+/i, "")
        .replace(/^(?:(?:please|plz|can\s+you|could\s+you|would\s+you|will\s+you|i\s+want\s+you\s+to|try\s+to)\s+)+/i, "")
        .trim();

    let match = text.match(
        /^(?:create|generate|make|draw|paint|render|design|sketch|produce|show\s+me)\s+(?:me\s+)?(?:an?\s+|some\s+)?(?:image|picture|pic|photo|photograph|artwork|art|illustration|wallpaper|logo|avatar|drawing|portrait|scene)\s*(?:of|for|about|showing|depicting|with|featuring|where)?\s*[:\-]?\s*(.+)$/i
    );
    if (!match) {
        match = text.match(/^(?:image|picture|pic|artwork)\s+(?:of|for)\s*[:\-]?\s*(.+)$/i);
    }
    if (!match) {
        const imagineMatch = text.match(/^(?:imagine|visualize|envision)\s+(?:me\s+)?(.+)$/i);
        if (imagineMatch) {
            const candidate = imagineMatch[1].trim();
            // Skip non-visual rhetorical uses like "imagine if...", "imagine that...", "imagine how..."
            if (
                !/^(?:if|that|how|what|why|when|where|whether|someone|nobody|everyone|not|having|being|living|going|doing|saying|thinking)\b/i.test(
                    candidate
                )
            ) {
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
    if (!match) return null;

    const prompt = match[1]
        .replace(/\s+(?:please|plz|for\s+me|in\s+chat|right\s+now|rn)[.!?]*$/i, "")
        .replace(/^[:"'\s]+|[:"'\s]+$/g, "")
        .trim();

    return prompt.length >= 2 ? prompt : null;
}

async function resolveContextualImagePrompt(
    userId: string,
    extractedPrompt: string,
    replyContext?: string
): Promise<string> {
    const cfg = getStorage().ai;
    const history = cfg.history?.[userId] ?? [];
    const needsContext =
        Boolean(replyContext) ||
        /\b(this|that|it|them|him|her|above|previous|context|same|what\s+we)\b/i.test(extractedPrompt) ||
        extractedPrompt.split(/\s+/).length <= 2;

    if (!needsContext || (!replyContext && history.length === 0)) {
        return extractedPrompt;
    }

    const specs = resolveTierSpecs("fast", false);
    const spec = specs[0] || {
        tier: "fast" as const,
        provider: "opencode" as const,
        modelId: "deepseek-v4-flash-free",
        apiKey: "",
        baseUrl: "https://opencode.ai/zen/v1",
    };

    try {
        const sys =
            "Rewrite the user's image request into ONE vivid, self-contained image generation prompt using the quoted/recent conversation context. Output ONLY the prompt text (under 300 chars), with no quotes or explanation.";
        const ctxPrompt = replyContext ? `${replyContext}\n\nImage request: ${extractedPrompt}` : `Image request: ${extractedPrompt}`;
        const refined = await callSpec(spec, sys, history.slice(-6), ctxPrompt, [], false);
        const clean = refined.replace(/^["'`]+|["'`]+$/g, "").trim();
        if (clean.length >= 4 && clean.length <= 450) {
            return clean;
        }
    } catch {
        // Fallback to combining reply quote context cleanly
    }

    if (replyContext) {
        const quoted = replyContext.replace(/^\[Replying to [^:]+:\s*"?|"?\]$/g, "").trim();
        if (quoted) return `${extractedPrompt} (${quoted.slice(0, 180)})`;
    }
    return extractedPrompt;
}

export async function generateNvidiaImage(
    prompt: string,
    channelId: string,
    replyMessageId?: string
): Promise<void> {
    const cleanPrompt = prompt.trim();
    const cleanChannelId = channelId.trim();
    if (!cleanPrompt) throw new Error("Enter an image prompt first.");
    if (!cleanChannelId) throw new Error("Select or enter a target Channel ID first.");

    const apiKey = resolveKeyForProvider("fast", "nvidia", getStorage().ai.nvidiaApiKey);
    let nvidiaError: string | null = null;

    // 1. Try Nvidia SD3 Medium when an Nvidia key is available
    if (apiKey) {
        try {
            const res = await fetchWithTimeout(
                "https://ai.api.nvidia.com/v1/genai/stabilityai/stable-diffusion-3-medium",
                {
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
                },
                25000
            );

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
        } catch (err: any) {
            nvidiaError = String(err?.message || err);
            logger.warn("Nvidia SD3 failed, trying free image fallback:", nvidiaError);
        }
    }

    // 2. Free image generation fallback (works with or without an Nvidia key)
    const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=1024&height=576&nologo=true`;
    let bytes: Uint8Array | undefined;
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
    } catch (fallbackErr: any) {
        if (nvidiaError) {
            throw new Error(`${nvidiaError} | Fallback failed: ${fallbackErr?.message || fallbackErr}`);
        }
        // Still allow direct URL embed fallback if image bytes fetch timed out
        logger.warn("Pollinations fetch failed, using direct URL fallback:", fallbackErr);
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

export async function sendAiPromptToChannel(prompt: string, channelId: string): Promise<string> {
    const cleanPrompt = prompt.trim();
    const cleanChannelId = channelId.trim();
    if (!cleanPrompt) throw new Error("Enter a prompt/message first.");
    if (!cleanChannelId) throw new Error("Select or enter a target Channel ID first.");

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

function splitMessageChunks(text: string, maxLen = 1950): string[] {
    if (text.length <= maxLen) return [text];
    const chunks: string[] = [];
    let rest = text;
    while (rest.length > maxLen) {
        let cut = rest.lastIndexOf("\n", maxLen);
        if (cut < maxLen * 0.4) cut = rest.lastIndexOf(" ", maxLen);
        if (cut < 1) cut = maxLen;
        chunks.push(rest.slice(0, cut));
        rest = rest.slice(cut).trimStart();
    }
    if (rest) chunks.push(rest);
    return chunks;
}

// Message batching buffer per channel+author
const pendingBatches = new Map<
    string,
    {
        timer: ReturnType<typeof setTimeout>;
        texts: string[];
        images: string[];
        lastMessage: any;
        channel: any;
    }
>();

async function processAiDispatch(
    message: any,
    channel: any,
    combinedText: string,
    imageUrls: string[]
): Promise<void> {
    const cfg = getStorage().ai;
    const channelId: string = message.channel_id;
    const authorId: string = message.author.id;
    const guildId: string | undefined = message.guild_id ?? channel?.guild_id;
    const guildName = guildId ? getGuildStore()?.getGuild?.(guildId)?.name : undefined;

    let replyContext: string | undefined;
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
            if (!cfg.history || typeof cfg.history !== "object") cfg.history = {};
            const limit = Math.max(2, Math.min(30, cfg.maxHistory || 10));
            const prev = cfg.history[authorId] ?? [];
            cfg.history[authorId] = [
                ...prev,
                { role: "user" as const, content: combinedText.trim() },
                { role: "assistant" as const, content: `[Generated image: ${finalPrompt}]` },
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
    } catch (err: any) {
        logger.error("AI dispatch/send error:", err);
        showToast(`AI reply error: ${String(err?.message || err).slice(0, 90)}`);
    } finally {
        clearInterval(typingKeepalive);
    }
}

function matchesBannedWord(text: string, word: string): boolean {
    const clean = word.trim();
    if (!clean) return false;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (/^[a-z0-9]/i.test(clean) && /[a-z0-9]$/i.test(clean)) {
        return new RegExp(`\\b${escaped}\\b`, "i").test(text);
    }
    return text.toLowerCase().includes(clean.toLowerCase());
}

export async function handleAiMessage(message: any, channel: any): Promise<void> {
    const cfg = getStorage().ai;
    if (cfg.enabled === false) return;

    const selfId = getCurrentUserId();
    if (!selfId || !message?.author || message.author.bot || message.author.id === selfId) return;
    if (IGNORED_TYPES.has(message.type)) return;

    const imageUrls: string[] = Array.isArray(message.attachments)
        ? message.attachments
              .filter((a: any) => typeof a?.url === "string" && (a.content_type?.startsWith("image/") || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(a.url)))
              .map((a: any) => a.url)
        : [];

    const content: string = (message.content || "").trim();
    if (!content && imageUrls.length === 0) return;

    const authorId: string = message.author.id;
    const channelId: string = message.channel_id;
    const guildId: string | undefined = message.guild_id ?? channel?.guild_id;

    if (cfg.blockedUsers.includes(authorId)) return;
    if (content && cfg.bannedWords.some((w) => matchesBannedWord(content, w))) return;

    const isMentioned =
        (Array.isArray(message.mentions) && message.mentions.some((u: any) => u?.id === selfId)) ||
        message.referenced_message?.author?.id === selfId ||
        content.includes(`<@${selfId}>`) ||
        content.includes(`<@!${selfId}>`);
    const isGroupDm = !guildId && channel?.type === 3;
    const isDm = !guildId && !isGroupDm;

    let shouldReply = false;

    if (cfg.freeWillChannels.includes(channelId)) {
        shouldReply = true;
    } else if (isDm) {
        if (cfg.dmMode === "all") shouldReply = true;
        else if (cfg.dmMode === "selected" && cfg.dmUsers.includes(authorId)) shouldReply = true;
        else if (cfg.dmMode === "off" && cfg.global) shouldReply = true;
    } else if (isGroupDm) {
        if (cfg.groupDmMode === "all") shouldReply = true;
        else if (cfg.groupDmMode === "mention" && isMentioned) shouldReply = true;
        else if (cfg.enabledGroups.includes(channelId)) shouldReply = true;
        else if (cfg.enabledGroupsMention.includes(channelId) && isMentioned) shouldReply = true;
    } else if (guildId) {
        if (cfg.serverMode === "all") shouldReply = true;
        else if (cfg.serverMode === "mention" && isMentioned) shouldReply = true;
        else if (cfg.serverMode === "selected") {
            if ((cfg.enabledServers.includes(guildId) || cfg.enabledChannels.includes(channelId)) && isMentioned) {
                shouldReply = true;
            }
        }
    }

    if (!shouldReply) return;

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
        timer: null as any,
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

export function clearAiBatches(): void {
    for (const batch of pendingBatches.values()) {
        clearTimeout(batch.timer);
    }
    pendingBatches.clear();
}
