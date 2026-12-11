import { logger } from "@vendetta";
import { FluxDispatcher } from "@vendetta/metro/common";
import { getChannelStore, getCurrentUserId } from "./lib/discord";
import { getStorage, initStorage, isUserAllowed } from "./lib/storage";
import { handleChatUtilities } from "./modules/utilities";
import { clearAiBatches, handleAiMessage } from "./modules/ai";
import { clearRpc, startRpcLoop, stopRpcLoop } from "./modules/rpc";
import { questRunner } from "./modules/quests";
import { serverCloner } from "./modules/cloner";
import {
    clearAllMimics,
    handleAfk,
    handleAutoReactions,
    handleMimic,
    handleMirror,
    handleWelcomer,
    stopSchedulers,
    syncSchedulers,
} from "./modules/automation";
import { handleChatPrefixCommand, registerChroloCommands } from "./commands";
import Settings from "./ui/Settings";

let unregisterCommands: Array<() => void> = [];
let messageHandler: ((event: any) => void) | null = null;
let memberAddHandler: ((event: any) => void) | null = null;

export default {
    onLoad() {
        initStorage();
        unregisterCommands = registerChroloCommands();
        startRpcLoop();
        syncSchedulers();

        messageHandler = async (event: any) => {
            try {
                const s = getStorage();
                if (!s.masterEnabled) return;

                const message = event?.message;
                if (!message?.id || !message?.channel_id) return;
                // Ignore optimistic local sending state until confirmed
                if (event?.optimistic || message.state === "SENDING") return;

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
            } catch (e) {
                logger.error("MESSAGE_CREATE handler error:", e);
            }
        };

        memberAddHandler = async (event: any) => {
            try {
                if (!getStorage().masterEnabled) return;
                await handleWelcomer(event);
            } catch (e) {
                logger.error("GUILD_MEMBER_ADD handler error:", e);
            }
        };

        FluxDispatcher.subscribe("MESSAGE_CREATE", messageHandler);
        FluxDispatcher.subscribe("GUILD_MEMBER_ADD", memberAddHandler);

        logger.log("Chrolo Revenge plugin loaded.");
    },

    onUnload() {
        if (messageHandler) {
            FluxDispatcher.unsubscribe("MESSAGE_CREATE", messageHandler);
            messageHandler = null;
        }
        if (memberAddHandler) {
            FluxDispatcher.unsubscribe("GUILD_MEMBER_ADD", memberAddHandler);
            memberAddHandler = null;
        }

        for (const unreg of unregisterCommands) {
            try {
                unreg();
            } catch {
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

        logger.log("Chrolo Revenge plugin unloaded.");
    },

    settings: Settings,
};
