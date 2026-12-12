import { storage } from "@vendetta/plugin";

export interface AfkLogEntry {
    id: string;
    user: string;
    userId: string;
    channel: string;
    guild: string;
    content: string;
    time: string;
}

export interface AutoMsgRule {
    id: string;
    channelId: string;
    message: string;
    interval: number;
    unit: "second" | "minute" | "hour" | "day";
}

export interface TimedMsgRule {
    id: string;
    channelId: string;
    message: string;
    triggerAt: number;
}

export interface MirrorRule {
    sourceId: string;
    targetId: string;
    mode: "channel" | "webhook";
    webhook?: string;
}

export interface WelcomerRule {
    channelId: string;
    textMessage: string;
}

export type AiProviderId =
    | "opencode"
    | "openai"
    | "google"
    | "anthropic"
    | "groq"
    | "openrouter"
    | "deepseek"
    | "xai"
    | "mistral"
    | "nvidia"
    | "ollama"
    | "custom";

export type AiDmMode = "off" | "all" | "selected";
export type AiGroupMode = "off" | "mention" | "all";
export type AiServerMode = "off" | "mention" | "selected" | "all";

export interface AiModelEndpoint {
    id: string;
    provider: AiProviderId;
    modelId: string;
    apiKey: string;
    baseUrl: string;
    enabled: boolean;
}

export type AiMultiStrategy = "fallback" | "round_robin";

export interface ChroloAiConfig {
    enabled: boolean;
    global: boolean;
    dmMode: AiDmMode;
    groupDmMode: AiGroupMode;
    serverMode: AiServerMode;
    enabledServers: string[];
    enabledChannels: string[];
    dmUsers: string[];
    enabledGroups: string[];
    enabledGroupsMention: string[];
    freeWillChannels: string[];
    aiName: string;
    backstory: string;
    personality: string;
    rules: string;
    bannedWords: string[];
    disablePing: boolean;
    blockedUsers: string[];
    endpoint: string;
    model: string;
    apiKey: string;
    nvidiaApiKey: string;
    fastProvider: AiProviderId;
    fastModel: string;
    fastApiKey: string;
    fastBaseUrl: string;
    deepProvider: AiProviderId;
    deepModel: string;
    deepApiKey: string;
    deepBaseUrl: string;
    fastModels: AiModelEndpoint[];
    deepModels: AiModelEndpoint[];
    multiModelStrategy: AiMultiStrategy;
    autoRoute: boolean;
    fallbackOnError: boolean;
    fallbackToFree: boolean;
    showModelBadge: boolean;
    enableContextualPrompt: boolean;
    enableReplyContext: boolean;
    enableVision: boolean;
    enableWebsiteTools: boolean;
    enableDuckDuckGo: boolean;
    enableBraveSearch: boolean;
    braveApiKey: string;
    geminiSearch: boolean;
    enableBatching: boolean;
    batchWindowSec: number;
    maxHistory: number;
    history: Record<string, Array<{ role: "user" | "assistant"; content: string }>>;
}

export interface ChroloStorage {
    masterEnabled: boolean;
    prefix: string;
    allowSelfOnly: boolean;
    allowedUsers: string[];
    utilities: {
        calculator: boolean;
        currency: boolean;
        ip: boolean;
        igFix: boolean;
        ytFix: boolean;
        chatPrefixCommands: boolean;
    };
    afk: {
        isOn: boolean;
        reason: string;
        logsEnabled: boolean;
        startTime: number;
        logs: AfkLogEntry[];
    };
    ai: ChroloAiConfig;
    rpc: {
        enabled: boolean;
        type: number;
        name: string;
        applicationId: string;
        details: string;
        state: string;
        largeImage: string;
        largeText: string;
        smallImage: string;
        smallText: string;
        button1Text: string;
        button1Url: string;
        button2Text: string;
        button2Url: string;
        enableProgressBar: boolean;
        startOffsetVal: number;
        startOffsetUnit: "minute" | "hour" | "day";
        endDurationVal: number;
        endDurationUnit: "minute" | "hour" | "day";
        startTimestamp: number;
        endTimestamp: number;
        spoofEnabled: boolean;
        spoofType: "none" | "playstation" | "crunchyroll";
        platform: string;
        gameSpoofing: boolean;
        selectedGame: string;
        epochGameTimestamp: number;
    };
    reactions: {
        global: boolean;
        enabledServers: string[];
        enabledChannels: string[];
        textTriggers: Record<string, string[]>;
        userTriggers: Record<string, string[]>;
    };
    clipboard: {
        triggers: Record<string, string>;
    };
    autoMsg: AutoMsgRule[];
    timedMsg: TimedMsgRule[];
    mirrors: Record<string, MirrorRule>;
    welcomer: Record<string, WelcomerRule>;
    qr: Record<string, { img: string; id?: string }>;
}

const DEFAULT_AI: ChroloAiConfig = {
    enabled: true,
    global: false,
    dmMode: "off",
    groupDmMode: "off",
    serverMode: "off",
    enabledServers: [] as string[],
    enabledChannels: [] as string[],
    dmUsers: [] as string[],
    enabledGroups: [] as string[],
    enabledGroupsMention: [] as string[],
    freeWillChannels: [] as string[],
    aiName: "Chrolo",
    backstory: "You are Chrolo, an intelligent, versatile AI assistant.",
    personality: "Helpful, concise, sharp, and adaptable.",
    rules: "Keep responses accurate and readable. Do not ping @everyone.",
    bannedWords: ["age", "year old", "y/o", "birth"],
    disablePing: false,
    blockedUsers: [] as string[],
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
    fastModels: [] as AiModelEndpoint[],
    deepModels: [] as AiModelEndpoint[],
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
    history: {} as Record<string, Array<{ role: "user" | "assistant"; content: string }>>,
};

export function initStorage(): ChroloStorage {
    if (storage.masterEnabled === undefined) storage.masterEnabled = true;
    if (storage.prefix === undefined) storage.prefix = "!";
    if (storage.allowSelfOnly === undefined) storage.allowSelfOnly = true;
    if (!Array.isArray(storage.allowedUsers)) storage.allowedUsers = [];

    storage.utilities = {
        calculator: true,
        currency: true,
        ip: true,
        igFix: true,
        ytFix: true,
        chatPrefixCommands: false,
        ...(storage.utilities || {}),
    };

    storage.afk = {
        isOn: false,
        reason: "I'm currently AFK.",
        logsEnabled: false,
        startTime: 0,
        logs: [],
        ...(storage.afk || {}),
    };

    const needsScopeMigration = !storage.ai || storage.ai.dmMode === undefined;
    storage.ai = {
        ...DEFAULT_AI,
        ...(storage.ai || {}),
        ...(needsScopeMigration ? { global: false } : {}),
    };
    if (!Array.isArray(storage.ai.fastModels)) storage.ai.fastModels = [];
    if (!Array.isArray(storage.ai.deepModels)) storage.ai.deepModels = [];

    // Normalize legacy model-pool entries that predate the `enabled` flag so they
    // aren't silently skipped as disabled by resolveTierSpecs.
    const normalizePool = (pool: AiModelEndpoint[]): AiModelEndpoint[] =>
        pool
            .filter((m) => m && typeof m === "object" && m.provider && m.modelId)
            .map((m) => ({ enabled: true, apiKey: "", baseUrl: "", ...(m as Partial<AiModelEndpoint>) })) as AiModelEndpoint[];
    storage.ai.fastModels = normalizePool(storage.ai.fastModels);
    storage.ai.deepModels = normalizePool(storage.ai.deepModels);

    storage.rpc = {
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
        ...(storage.rpc || {}),
    };

    storage.reactions = {
        global: false,
        enabledServers: [],
        enabledChannels: [],
        textTriggers: {},
        userTriggers: {},
        ...(storage.reactions || {}),
    };

    storage.clipboard = {
        triggers: {},
        ...(storage.clipboard || {}),
    };

    if (!Array.isArray(storage.autoMsg)) storage.autoMsg = [];
    if (!Array.isArray(storage.timedMsg)) storage.timedMsg = [];
    if (!storage.mirrors || typeof storage.mirrors !== "object") storage.mirrors = {};
    if (!storage.welcomer || typeof storage.welcomer !== "object") storage.welcomer = {};
    if (!storage.qr || typeof storage.qr !== "object") storage.qr = {};

    return storage as ChroloStorage;
}

export function getStorage(): ChroloStorage {
    return storage as ChroloStorage;
}

export function isUserAllowed(userId: string, selfId?: string): boolean {
    const s = getStorage();
    if (selfId && userId === selfId) return true;
    if (s.allowSelfOnly) return false;
    return s.allowedUsers.includes(userId);
}
