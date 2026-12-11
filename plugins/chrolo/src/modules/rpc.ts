import { FluxDispatcher } from "@vendetta/metro/common";
import { getStorage } from "../lib/storage";
import { getCurrentUserId } from "../lib/discord";

const RPC_SOCKET_ID = "ChroloRPC";

export const SPOOF_GAMES: Record<string, { appId: string; name: string; img: string }> = {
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

let rpcTimer: ReturnType<typeof setInterval> | null = null;
let gameStartEpoch = Date.now();

function buildActivityPayload(): Record<string, any> | null {
    const { rpc } = getStorage();
    if (!rpc.enabled) return null;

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

    const activity: Record<string, any> = {
        application_id: rpc.applicationId || getCurrentUserId() || "0",
        name: rpc.name || "Chrolo",
        type: typeof rpc.type === "number" ? rpc.type : 0,
    };

    if (activity.type === 1) {
        activity.url = "https://twitch.tv/discord";
    }
    if (rpc.details) activity.details = rpc.details;
    if (rpc.state) activity.state = rpc.state;

    if (rpc.enableProgressBar && rpc.endTimestamp > 0) {
        activity.timestamps = {
            start: rpc.startTimestamp || Date.now(),
            end: rpc.endTimestamp,
        };
    } else if (rpc.startTimestamp > 0) {
        activity.timestamps = { start: rpc.startTimestamp };
    }

    const assets: Record<string, string> = {};
    if (rpc.largeImage) {
        assets.large_image = rpc.largeImage;
        if (rpc.largeText) assets.large_text = rpc.largeText;
    }
    if (rpc.smallImage) {
        assets.small_image = rpc.smallImage;
        if (rpc.smallText) assets.small_text = rpc.smallText;
    }
    if (Object.keys(assets).length > 0) activity.assets = assets;

    const isValidUrl = (u: string) => u && (u.startsWith("http://") || u.startsWith("https://"));
    const buttons: string[] = [];
    const buttonUrls: string[] = [];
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

export function applyRpc(): void {
    const activity = buildActivityPayload();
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
    }, 60_000);
}

export function stopRpcLoop(): void {
    if (rpcTimer) {
        clearInterval(rpcTimer);
        rpcTimer = null;
    }
}
