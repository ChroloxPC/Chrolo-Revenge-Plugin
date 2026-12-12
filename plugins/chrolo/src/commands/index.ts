import { registerCommand, CommandArgsItem } from "@vendetta/commands";
import {
    delay,
    deleteMessage,
    getCurrentUserId,
    getRestAPI,
    sendChannelMessage,
    sendDirectMessage,
    sendEphemeral,
} from "../lib/discord";
import { getStorage } from "../lib/storage";
import { convertCurrency, evaluateMath, fetchWaifuMedia, lookupIp, WAIFU_ACTIONS } from "../modules/utilities";
import { generateAiReply, generateNvidiaImage } from "../modules/ai";
import { applyRpc, clearRpc, SPOOF_GAMES, startRpcLoop, stopRpcLoop } from "../modules/rpc";
import { questRunner } from "../modules/quests";
import { serverCloner } from "../modules/cloner";
import { addMimic, removeMimic } from "../modules/automation";

function getArg<T = any>(args: CommandArgsItem[], name: string): T | undefined {
    return args.find((a) => a.name === name)?.value as T | undefined;
}

export function registerChroloCommands(): Array<() => void> {
    const unreg: Array<() => void> = [];

    // /chrolo — Help & Status
    unreg.push(
        registerCommand({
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
        })
    );

    // /chrolo-calc
    unreg.push(
        registerCommand({
            name: "chrolo-calc",
            description: "Evaluate a math expression",
            options: [
                { name: "expression", description: "Math expression (e.g. (5+3)*2)", type: 3, required: true },
                { name: "send", description: "Send result publicly to chat", type: 5, required: false },
            ],
            execute: async (args, ctx) => {
                const expr = getArg<string>(args, "expression") || "";
                const pub = Boolean(getArg<boolean>(args, "send"));
                const res = evaluateMath(expr);
                const output = res === null ? `Could not evaluate \`${expr}\`.` : `\`${expr}\` = **${res}**`;
                if (pub && res !== null) {
                    await sendChannelMessage(ctx.channel.id, res.toString());
                } else {
                    sendEphemeral(ctx.channel.id, output);
                }
            },
        })
    );

    // /chrolo-currency
    unreg.push(
        registerCommand({
            name: "chrolo-currency",
            description: "Convert fiat or crypto currency",
            options: [
                { name: "amount", description: "Amount to convert", type: 3, required: true },
                { name: "from", description: "Source currency (e.g. USD, BTC)", type: 3, required: true },
                { name: "to", description: "Target currency (e.g. INR, EUR)", type: 3, required: true },
                { name: "send", description: "Send publicly", type: 5, required: false },
            ],
            execute: async (args, ctx) => {
                const amount = parseFloat(getArg<string>(args, "amount") || "1");
                const from = getArg<string>(args, "from") || "USD";
                const to = getArg<string>(args, "to") || "INR";
                const pub = Boolean(getArg<boolean>(args, "send"));
                if (isNaN(amount)) {
                    sendEphemeral(ctx.channel.id, "Invalid amount.");
                    return;
                }
                const res = await convertCurrency(amount, from, to);
                if (!res) {
                    sendEphemeral(ctx.channel.id, `Could not convert ${from} to ${to}.`);
                    return;
                }
                if (pub) await sendChannelMessage(ctx.channel.id, res);
                else sendEphemeral(ctx.channel.id, res);
            },
        })
    );

    // /chrolo-ip
    unreg.push(
        registerCommand({
            name: "chrolo-ip",
            description: "Look up IP address or domain geolocation",
            options: [
                { name: "target", description: "IP address or domain", type: 3, required: true },
                { name: "send", description: "Send publicly", type: 5, required: false },
            ],
            execute: async (args, ctx) => {
                const target = getArg<string>(args, "target") || "";
                const pub = Boolean(getArg<boolean>(args, "send"));
                try {
                    const res = await lookupIp(target);
                    if (pub) await sendChannelMessage(ctx.channel.id, res);
                    else sendEphemeral(ctx.channel.id, res);
                } catch (e: any) {
                    sendEphemeral(ctx.channel.id, `IP lookup error: ${e?.message || e}`);
                }
            },
        })
    );

    // /chrolo-afk
    unreg.push(
        registerCommand({
            name: "chrolo-afk",
            description: "Toggle AFK auto-reply mode",
            options: [
                { name: "enabled", description: "Turn AFK on or off", type: 5, required: true },
                { name: "reason", description: "Optional AFK message", type: 3, required: false },
            ],
            execute: (args, ctx) => {
                const enabled = Boolean(getArg<boolean>(args, "enabled"));
                const reason = getArg<string>(args, "reason");
                const afk = getStorage().afk;
                afk.isOn = enabled;
                if (reason !== undefined) afk.reason = reason;
                if (enabled) afk.startTime = Date.now();
                sendEphemeral(
                    ctx.channel.id,
                    `AFK is now **${enabled ? "ON" : "OFF"}**${enabled ? ` (${afk.reason})` : ""}.`
                );
            },
        })
    );

    // /chrolo-ai
    unreg.push(
        registerCommand({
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
                const prompt = getArg<string>(args, "prompt");
                const forceDeep = Boolean(getArg<boolean>(args, "deep"));
                const forceWebSearch = Boolean(getArg<boolean>(args, "web"));
                const toggleCh = getArg<boolean>(args, "toggle_channel");
                const resetHist = Boolean(getArg<boolean>(args, "reset_history"));
                const pub = Boolean(getArg<boolean>(args, "send"));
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
                    } else {
                        s.ai.enabledChannels.push(ctx.channel.id);
                        if (s.ai.serverMode === "off") s.ai.serverMode = "selected";
                        sendEphemeral(ctx.channel.id, "AI auto-reply **enabled** for this channel (on mention).");
                    }
                    if (!prompt) return;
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
                    } else {
                        sendEphemeral(ctx.channel.id, reply.slice(0, 1950));
                    }
                } catch (e: any) {
                    sendEphemeral(ctx.channel.id, `AI error: ${e?.message || e}`);
                }
            },
        })
    );

    // /chrolo-img
    unreg.push(
        registerCommand({
            name: "chrolo-img",
            description: "Generate an image with Nvidia SD3 Medium",
            options: [{ name: "prompt", description: "Image generation prompt", type: 3, required: true }],
            execute: async (args, ctx) => {
                if (getStorage().ai.enabled === false) {
                    sendEphemeral(ctx.channel.id, "AI section is currently turned **OFF**. Re-enable it in Plugin Settings -> AI Studio.");
                    return;
                }
                const prompt = getArg<string>(args, "prompt") || "";
                sendEphemeral(ctx.channel.id, `Generating image for: \`${prompt}\`...`);
                try {
                    await generateNvidiaImage(prompt, ctx.channel.id);
                } catch (e: any) {
                    sendEphemeral(ctx.channel.id, `Image error: ${e?.message || e}`);
                }
            },
        })
    );

    // /chrolo-rpc
    unreg.push(
        registerCommand({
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
                const enabled = Boolean(getArg<boolean>(args, "enabled"));
                const spoof = getArg<string>(args, "spoof");
                const game = getArg<string>(args, "game");
                const typeStr = getArg<string>(args, "type");
                const name = getArg<string>(args, "name");
                const details = getArg<string>(args, "details");
                const state = getArg<string>(args, "state");

                const { rpc } = getStorage();
                rpc.enabled = enabled;

                if (spoof !== undefined) {
                    const sk = spoof.toLowerCase();
                    if (sk === "playstation" || sk === "ps5") {
                        rpc.spoofEnabled = true;
                        rpc.spoofType = "playstation";
                        rpc.platform = "ps5";
                    } else if (sk === "crunchyroll") {
                        rpc.spoofEnabled = true;
                        rpc.spoofType = "crunchyroll";
                    } else {
                        rpc.spoofEnabled = false;
                        rpc.spoofType = "none";
                    }
                }

                if (game !== undefined) {
                    const key = game.toLowerCase();
                    if (key === "none" || key === "off") {
                        rpc.gameSpoofing = false;
                        rpc.selectedGame = "none";
                    } else if (SPOOF_GAMES[key]) {
                        rpc.gameSpoofing = true;
                        rpc.selectedGame = key;
                        rpc.epochGameTimestamp = Date.now();
                    }
                }

                if (typeStr !== undefined) {
                    const map: Record<string, number> = {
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

                if (name !== undefined) rpc.name = name;
                if (details !== undefined) rpc.details = details;
                if (state !== undefined) rpc.state = state;

                if (enabled) {
                    startRpcLoop();
                    await applyRpc();
                    const modeLabel = rpc.gameSpoofing
                        ? `Game: ${rpc.selectedGame}`
                        : rpc.spoofEnabled && rpc.spoofType !== "none"
                          ? `${rpc.name} (${rpc.spoofType})`
                          : rpc.name;
                    sendEphemeral(ctx.channel.id, `RPC **enabled** — \`${modeLabel}\`.`);
                } else {
                    stopRpcLoop();
                    clearRpc();
                    sendEphemeral(ctx.channel.id, "RPC **disabled**.");
                }
            },
        })
    );

    // /chrolo-quests
    unreg.push(
        registerCommand({
            name: "chrolo-quests",
            description: "Auto-complete active Discord quests or claim completed rewards",
            options: [
                { name: "action", description: "start | stop | list | claim", type: 3, required: false },
            ],
            execute: async (args, ctx) => {
                const action = (getArg<string>(args, "action") || "start").toLowerCase();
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
                        const lines = valid.map(
                            (q) => `• **${q.config.messages?.quest_name || q.config.application?.name}** (\`${q.id}\`)`
                        );
                        sendEphemeral(ctx.channel.id, lines.join("\n"));
                    } catch (e: any) {
                        sendEphemeral(ctx.channel.id, `Quest fetch failed: ${e?.message || e}`);
                    }
                    return;
                }

                sendEphemeral(ctx.channel.id, "Started Quest auto-completer. Check Plugin Settings -> Quests & Clone for live logs.");
                void questRunner.runAllValid();
            },
        })
    );

    // /chrolo-clone
    unreg.push(
        registerCommand({
            name: "chrolo-clone",
            description: "Clone a server structure into a target server",
            options: [
                { name: "source_guild_id", description: "Source Server ID (or 'stop')", type: 3, required: true },
                { name: "target_guild_id", description: "Target Server ID", type: 3, required: false },
            ],
            execute: async (args, ctx) => {
                const src = getArg<string>(args, "source_guild_id") || "";
                const dst = getArg<string>(args, "target_guild_id") || "";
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
                serverCloner.cloneServer(src, dst).catch((e: any) => {
                    sendEphemeral(ctx.channel.id, `Cloner error: ${e?.message || e}`);
                });
            },
        })
    );

    // /chrolo-purge
    unreg.push(
        registerCommand({
            name: "chrolo-purge",
            description: "Delete your own recent messages in this channel",
            options: [{ name: "count", description: "Number of own messages to delete (1-50)", type: 4, required: true }],
            execute: async (args, ctx) => {
                const count = Math.min(50, Math.max(1, getArg<number>(args, "count") || 5));
                const selfId = getCurrentUserId();
                const RestAPI = getRestAPI();
                if (!selfId || !RestAPI?.get) {
                    sendEphemeral(ctx.channel.id, "RestAPI unavailable.");
                    return;
                }

                sendEphemeral(ctx.channel.id, `Purging up to ${count} of your messages...`);
                try {
                    const res = await RestAPI.get({ url: `/channels/${ctx.channel.id}/messages?limit=100` });
                    const msgs: any[] = res?.body ?? res ?? [];
                    const own = msgs.filter((m) => m?.author?.id === selfId).slice(0, count);
                    let deleted = 0;
                    for (const m of own) {
                        await deleteMessage(ctx.channel.id, m.id).catch(() => {});
                        deleted++;
                        await delay(800);
                    }
                    sendEphemeral(ctx.channel.id, `Purged ${deleted} message(s).`);
                } catch (e: any) {
                    sendEphemeral(ctx.channel.id, `Purge failed: ${e?.message || e}`);
                }
            },
        })
    );

    // /chrolo-mimic
    unreg.push(
        registerCommand({
            name: "chrolo-mimic",
            description: "Mimic a user's messages for 10 minutes",
            options: [
                { name: "user", description: "Target user", type: 6, required: true },
                { name: "off", description: "Stop mimicking this user", type: 5, required: false },
            ],
            execute: (args, ctx) => {
                const userId = getArg<string>(args, "user");
                const off = Boolean(getArg<boolean>(args, "off"));
                if (!userId) return;
                if (off) {
                    removeMimic(userId);
                    sendEphemeral(ctx.channel.id, `Stopped mimicking <@${userId}>.`);
                } else {
                    if (userId === getCurrentUserId()) {
                        sendEphemeral(ctx.channel.id, "Cannot mimic yourself.");
                        return;
                    }
                    addMimic(userId);
                    sendEphemeral(ctx.channel.id, `Mimicking <@${userId}> for 10 minutes.`);
                }
            },
        })
    );

    // /chrolo-waifu
    unreg.push(
        registerCommand({
            name: "chrolo-waifu",
            description: "Fetch anime/reaction image (waifu, neko, hug, kiss, pat, slap, ...)",
            options: [
                { name: "action", description: "Action name (default: waifu)", type: 3, required: false },
                { name: "send", description: "Send publicly to chat", type: 5, required: false },
            ],
            execute: async (args, ctx) => {
                const action = (getArg<string>(args, "action") || "waifu").toLowerCase();
                const pub = Boolean(getArg<boolean>(args, "send"));
                const isNsfw = ctx.channel.guild_id ? Boolean(ctx.channel.nsfw) : true;

                if (!WAIFU_ACTIONS.some((a) => a.name === action)) {
                    sendEphemeral(
                        ctx.channel.id,
                        `Available actions: ${WAIFU_ACTIONS.map((a) => `\`${a.name}\``).join(", ")}`
                    );
                    return;
                }

                try {
                    const url = await fetchWaifuMedia(action, isNsfw);
                    if (!url) {
                        sendEphemeral(ctx.channel.id, "No image found (or NSFW action used in SFW channel).");
                        return;
                    }
                    if (pub) await sendChannelMessage(ctx.channel.id, url);
                    else sendEphemeral(ctx.channel.id, url);
                } catch (e: any) {
                    sendEphemeral(ctx.channel.id, `Fetch error: ${e?.message || e}`);
                }
            },
        })
    );

    // /chrolo-dm
    unreg.push(
        registerCommand({
            name: "chrolo-dm",
            description: "Send a DM to a user ID",
            options: [
                { name: "user_id", description: "Recipient User ID", type: 3, required: true },
                { name: "message", description: "Message text", type: 3, required: true },
            ],
            execute: async (args, ctx) => {
                const userId = getArg<string>(args, "user_id") || "";
                const message = getArg<string>(args, "message") || "";
                try {
                    await sendDirectMessage(userId, message);
                    sendEphemeral(ctx.channel.id, `DM sent to \`${userId}\`.`);
                } catch (e: any) {
                    sendEphemeral(ctx.channel.id, `DM failed: ${e?.message || e}`);
                }
            },
        })
    );

    // /chrolo-say
    unreg.push(
        registerCommand({
            name: "chrolo-say",
            description: "Send plain text to the current channel",
            options: [{ name: "text", description: "Message text", type: 3, required: true }],
            execute: async (args, ctx) => {
                const text = getArg<string>(args, "text") || "";
                if (!text.trim()) return;
                await sendChannelMessage(ctx.channel.id, text);
            },
        })
    );

    // /chrolo-clip
    unreg.push(
        registerCommand({
            name: "chrolo-clip",
            description: "Send a saved clipboard snippet",
            options: [
                { name: "trigger", description: "Snippet trigger key (omit to list)", type: 3, required: false },
            ],
            execute: async (args, ctx) => {
                const trigger = getArg<string>(args, "trigger");
                const triggers = getStorage().clipboard.triggers;
                if (!trigger) {
                    const keys = Object.keys(triggers);
                    sendEphemeral(
                        ctx.channel.id,
                        keys.length ? `Saved triggers: ${keys.map((k) => `\`${k}\``).join(", ")}` : "No clipboard triggers saved."
                    );
                    return;
                }
                const value = triggers[trigger];
                if (!value) {
                    sendEphemeral(ctx.channel.id, `Trigger \`${trigger}\` not found.`);
                    return;
                }
                await sendChannelMessage(ctx.channel.id, value);
            },
        })
    );

    return unreg;
}

export async function handleChatPrefixCommand(message: any): Promise<boolean> {
    const s = getStorage();
    if (!s.utilities.chatPrefixCommands) return false;

    const prefix = s.prefix || "!";
    const content: string = message.content || "";
    if (!content.startsWith(prefix)) return false;

    const parts = content.slice(prefix.length).trim().split(/\s+/);
    const cmd = parts.shift()?.toLowerCase();
    if (!cmd) return false;

    const channelId: string = message.channel_id;
    const selfId = getCurrentUserId();

    const clipResponse = s.clipboard.triggers[cmd];
    if (clipResponse) {
        if (message.author?.id === selfId) {
            await deleteMessage(channelId, message.id).catch(() => {});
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
            await deleteMessage(channelId, message.id).catch(() => {});
        }
        await sendChannelMessage(channelId, parts.join(" "));
        return true;
    }

    return false;
}
