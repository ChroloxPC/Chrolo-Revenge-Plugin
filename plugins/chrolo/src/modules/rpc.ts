import { findByProps } from "@vendetta/metro";
import { FluxDispatcher } from "@vendetta/metro/common";
import { getStorage } from "../lib/storage";
import { getCurrentUserId } from "../lib/discord";

const RPC_SOCKET_ID = "ChroloRPC";

export const ACTIVITY_TYPES: Array<{ value: number; label: string }> = [
    { value: 0, label: "Playing" },
    { value: 1, label: "Streaming" },
    { value: 2, label: "Listening" },
    { value: 3, label: "Watching" },
    { value: 5, label: "Competing" },
];

export const SPOOF_APPS: Record<
    "playstation" | "crunchyroll",
    { appId: string; name: string; platform?: string; icon: string }
> = {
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

export const PLATFORM_TAGS: Array<{ value: string; label: string }> = [
    { value: "", label: "None" },
    { value: "ps5", label: "PS5" },
    { value: "ps4", label: "PS4" },
    { value: "xbox", label: "Xbox" },
    { value: "desktop", label: "Desktop" },
    { value: "embedded", label: "Embedded" },
];

export const SPOOF_GAMES: Record<string, { appId: string; name: string; img: string; platform: string }> = {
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

let rpcTimer: ReturnType<typeof setInterval> | null = null;
const assetCache = new Map<string, string>();
let _assetModule: any;

function unitToMs(val: number, unit: string): number {
    if (!val || val <= 0 || isNaN(val)) return 0;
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

async function resolveAssetKey(appId: string, raw?: string): Promise<string | undefined> {
    const val = raw?.trim();
    if (!val) return undefined;
    if (!val.startsWith("http://") && !val.startsWith("https://")) return val;

    const cacheKey = `${appId}:${val}`;
    const cached = assetCache.get(cacheKey);
    if (cached) return cached;

    try {
        _assetModule ??= findByProps("fetchAssetIds");
        if (_assetModule?.fetchAssetIds) {
            const res = await _assetModule.fetchAssetIds(appId, [val]);
            const resolved = Array.isArray(res) ? res[0] : undefined;
            if (resolved) {
                assetCache.set(cacheKey, resolved);
                return resolved;
            }
        }
    } catch {
        // fallback to raw URL
    }
    return val;
}

async function buildActivityPayload(): Promise<Record<string, any> | null> {
    const { rpc } = getStorage();
    if (!rpc.enabled) return null;

    if (rpc.gameSpoofing && rpc.selectedGame && SPOOF_GAMES[rpc.selectedGame]) {
        const game = SPOOF_GAMES[rpc.selectedGame];
        if (!rpc.epochGameTimestamp) rpc.epochGameTimestamp = Date.now();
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

    const activity: Record<string, any> = {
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
    if (rpc.details?.trim()) activity.details = rpc.details.trim();
    if (rpc.state?.trim()) activity.state = rpc.state.trim();

    const startOffsetMs = unitToMs(Number(rpc.startOffsetVal), rpc.startOffsetUnit);
    const endDurationMs = unitToMs(Number(rpc.endDurationVal), rpc.endDurationUnit);

    if (rpc.enableProgressBar && endDurationMs > 0) {
        const start = rpc.startTimestamp > 0 ? rpc.startTimestamp : Date.now() - startOffsetMs;
        activity.timestamps = {
            start,
            end: rpc.endTimestamp > 0 ? rpc.endTimestamp : start + endDurationMs,
        };
    } else if (rpc.startTimestamp > 0) {
        activity.timestamps = { start: rpc.startTimestamp };
    } else if (startOffsetMs > 0) {
        activity.timestamps = { start: Date.now() - startOffsetMs };
    }

    const [largeImg, smallImg] = await Promise.all([
        resolveAssetKey(appId, rpc.largeImage),
        resolveAssetKey(appId, rpc.smallImage),
    ]);

    const assets: Record<string, string> = {};
    if (largeImg) {
        assets.large_image = largeImg;
        if (rpc.largeText?.trim()) assets.large_text = rpc.largeText.trim();
    }
    if (smallImg) {
        assets.small_image = smallImg;
        if (rpc.smallText?.trim()) assets.small_text = rpc.smallText.trim();
    }
    if (Object.keys(assets).length > 0) activity.assets = assets;

    const isValidUrl = (u: string) => u && (u.startsWith("http://") || u.startsWith("https://"));
    const buttons: string[] = [];
    const buttonUrls: string[] = [];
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

export async function applyRpc(): Promise<void> {
    const activity = await buildActivityPayload();
    FluxDispatcher.dispatch({
        type: "LOCAL_ACTIVITY_UPDATE",
        activity,
        socketId: RPC_SOCKET_ID,
    });
}

export function clearRpc(): void {
    FluxDispatcher.dispatch({
        type: "LOCAL_ACTIVITY_UPDATE",
        activity: null,
        socketId: RPC_SOCKET_ID,
    });
}

export function startRpcLoop(): void {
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
    }, 60_000);
}

export function stopRpcLoop(): void {
    if (rpcTimer) {
        clearInterval(rpcTimer);
        rpcTimer = null;
    }
}
