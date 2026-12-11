import { React, ReactNative } from "@vendetta/metro/common";
import { useProxy } from "@vendetta/storage";
import { Forms, Codeblock } from "@vendetta/ui/components";
import { showToast } from "@vendetta/ui/toasts";
import { getStorage } from "../lib/storage";
import { applyRpc, clearRpc, SPOOF_GAMES, startRpcLoop, stopRpcLoop } from "../modules/rpc";
import { questRunner } from "../modules/quests";
import { serverCloner } from "../modules/cloner";
import { syncSchedulers } from "../modules/automation";

const { ScrollView, View, Text, TouchableOpacity } = ReactNative;
const { FormSection, FormRow, FormSwitchRow, FormInput, FormDivider } = Forms;

type TabKey = "general" | "ai" | "rpc" | "tools" | "auto";

const TABS: Array<{ key: TabKey; label: string }> = [
    { key: "general", label: "General" },
    { key: "ai", label: "AI" },
    { key: "rpc", label: "RPC" },
    { key: "tools", label: "Quests/Clone" },
    { key: "auto", label: "Automation" },
];

function ActionButton({
    title,
    onPress,
    danger = false,
}: {
    title: string;
    onPress: () => void;
    danger?: boolean;
}) {
    return (
        <TouchableOpacity
            onPress={onPress}
            style={{
                backgroundColor: danger ? "#DA373C" : "#5865F2",
                paddingVertical: 10,
                paddingHorizontal: 14,
                borderRadius: 8,
                alignItems: "center",
                marginHorizontal: 16,
                marginVertical: 6,
            }}
        >
            <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14 }}>{title}</Text>
        </TouchableOpacity>
    );
}

function parseCsvList(raw: string): string[] {
    return raw
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
}

export default function Settings() {
    const s = useProxy(getStorage());
    const [tab, setTab] = React.useState<TabKey>("general");
    const [, forceUpdate] = React.useReducer((x: number) => x + 1, 0);

    // Tools inputs
    const [cloneSrc, setCloneSrc] = React.useState("");
    const [cloneDst, setCloneDst] = React.useState("");
    const [cloneDelCh, setCloneDelCh] = React.useState(true);
    const [cloneDelRoles, setCloneDelRoles] = React.useState(true);
    const [cloneEmojis, setCloneEmojis] = React.useState(false);
    const [cloneInfo, setCloneInfo] = React.useState(false);

    // Automation inputs
    const [clipKey, setClipKey] = React.useState("");
    const [clipVal, setClipVal] = React.useState("");
    const [reactTrigger, setReactTrigger] = React.useState("");
    const [reactEmoji, setReactEmoji] = React.useState("");
    const [autoCh, setAutoCh] = React.useState("");
    const [autoMsgText, setAutoMsgText] = React.useState("");
    const [autoInterval, setAutoInterval] = React.useState("30");
    const [mirrorSrc, setMirrorSrc] = React.useState("");
    const [mirrorDst, setMirrorDst] = React.useState("");
    const [mirrorWebhook, setMirrorWebhook] = React.useState("");
    const [welcomeGuild, setWelcomeGuild] = React.useState("");
    const [welcomeCh, setWelcomeCh] = React.useState("");
    const [welcomeText, setWelcomeText] = React.useState("Welcome {user} to {server}! Member #{count}");

    React.useEffect(() => {
        const unsubQ = questRunner.subscribe(forceUpdate);
        const unsubC = serverCloner.subscribe(forceUpdate);
        return () => {
            unsubQ();
            unsubC();
        };
    }, []);

    return (
        <ScrollView style={{ flex: 1 }}>
            {/* Top Tab Strip */}
            <View
                style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    paddingHorizontal: 10,
                    paddingVertical: 10,
                    gap: 6,
                }}
            >
                {TABS.map((t) => {
                    const active = tab === t.key;
                    return (
                        <TouchableOpacity
                            key={t.key}
                            onPress={() => setTab(t.key)}
                            style={{
                                paddingHorizontal: 12,
                                paddingVertical: 7,
                                borderRadius: 16,
                                backgroundColor: active ? "#5865F2" : "rgba(128,128,128,0.22)",
                            }}
                        >
                            <Text style={{ color: "#FFFFFF", fontWeight: active ? "700" : "500", fontSize: 12 }}>
                                {t.label}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            {tab === "general" && (
                <>
                    <FormSection title="Core">
                        <FormSwitchRow
                            label="Enable Chrolo"
                            subLabel="Master switch for chat handlers, AFK, AI, and automations."
                            value={s.masterEnabled}
                            onValueChange={(v: boolean) => {
                                s.masterEnabled = v;
                            }}
                        />
                        <FormSwitchRow
                            label="Self-Only Chat Triggers"
                            subLabel="Only your own messages can trigger utilities (calc, currency, IP, IG/YT)."
                            value={s.allowSelfOnly}
                            onValueChange={(v: boolean) => {
                                s.allowSelfOnly = v;
                            }}
                        />
                        <FormSwitchRow
                            label="Enable Legacy Prefix Commands"
                            subLabel="Allows !ping, !say, and !<clipboard> in chat in addition to /chrolo-* slash commands."
                            value={s.utilities.chatPrefixCommands}
                            onValueChange={(v: boolean) => {
                                s.utilities.chatPrefixCommands = v;
                            }}
                        />
                        <FormInput
                            title="Chat Prefix"
                            value={s.prefix}
                            placeholder="!"
                            onChange={(v: string) => {
                                s.prefix = v || "!";
                            }}
                        />
                        {!s.allowSelfOnly && (
                            <FormInput
                                title="Allowed User IDs (comma separated)"
                                value={s.allowedUsers.join(", ")}
                                placeholder="123456789012345678"
                                onChange={(v: string) => {
                                    s.allowedUsers = parseCsvList(v);
                                }}
                            />
                        )}
                    </FormSection>

                    <FormSection title="Chat Utilities">
                        <FormSwitchRow
                            label="Auto Calculator"
                            subLabel="Evaluate math expressions like 25*(4+2) sent in chat."
                            value={s.utilities.calculator}
                            onValueChange={(v: boolean) => {
                                s.utilities.calculator = v;
                            }}
                        />
                        <FormSwitchRow
                            label="Currency Converter"
                            subLabel="Convert phrases like '10 usd to inr' or '0.5 btc in usd'."
                            value={s.utilities.currency}
                            onValueChange={(v: boolean) => {
                                s.utilities.currency = v;
                            }}
                        />
                        <FormSwitchRow
                            label="IP Lookup"
                            subLabel="Reply to 'ip 1.1.1.1' with geolocation details."
                            value={s.utilities.ip}
                            onValueChange={(v: boolean) => {
                                s.utilities.ip = v;
                            }}
                        />
                        <FormSwitchRow
                            label="Instagram Embed Fix"
                            subLabel="Reply with kkinstagram.com links for Instagram posts/reels."
                            value={s.utilities.igFix}
                            onValueChange={(v: boolean) => {
                                s.utilities.igFix = v;
                            }}
                        />
                        <FormSwitchRow
                            label="YouTube Embed Fix"
                            subLabel="Reply with koutube.com links for YouTube URLs."
                            value={s.utilities.ytFix}
                            onValueChange={(v: boolean) => {
                                s.utilities.ytFix = v;
                            }}
                        />
                    </FormSection>

                    <FormSection title="AFK Mode">
                        <FormSwitchRow
                            label="AFK Auto-Reply"
                            subLabel="Automatically reply when mentioned or DMed (5 min cooldown per user)."
                            value={s.afk.isOn}
                            onValueChange={(v: boolean) => {
                                s.afk.isOn = v;
                                if (v) s.afk.startTime = Date.now();
                            }}
                        />
                        <FormInput
                            title="AFK Reason"
                            value={s.afk.reason}
                            placeholder="I'm currently AFK."
                            onChange={(v: string) => {
                                s.afk.reason = v;
                            }}
                        />
                        <FormSwitchRow
                            label="Log Mentions & DMs"
                            subLabel={`Stored logs: ${s.afk.logs.length}/50`}
                            value={s.afk.logsEnabled}
                            onValueChange={(v: boolean) => {
                                s.afk.logsEnabled = v;
                            }}
                        />
                        {s.afk.logs.length > 0 && (
                            <>
                                <View style={{ paddingHorizontal: 16, paddingVertical: 6 }}>
                                    <Codeblock>
                                        {s.afk.logs
                                            .slice(0, 8)
                                            .map((l: any) => `[${l.time}] ${l.user} (${l.guild}/#${l.channel}): ${l.content}`)
                                            .join("\n")}
                                    </Codeblock>
                                </View>
                                <ActionButton
                                    title="Clear AFK Logs"
                                    danger
                                    onPress={() => {
                                        s.afk.logs = [];
                                        showToast("AFK logs cleared");
                                    }}
                                />
                            </>
                        )}
                    </FormSection>
                </>
            )}

            {tab === "ai" && (
                <>
                    <FormSection title="AI Auto-Reply">
                        <FormSwitchRow
                            label="Global AI Mode"
                            subLabel="Reply to incoming messages everywhere (use cautiously)."
                            value={s.ai.global}
                            onValueChange={(v: boolean) => {
                                s.ai.global = v;
                            }}
                        />
                        <FormSwitchRow
                            label="Disable Reply Ping"
                            subLabel="Send AI responses without replying/pinging the user."
                            value={s.ai.disablePing}
                            onValueChange={(v: boolean) => {
                                s.ai.disablePing = v;
                            }}
                        />
                        <FormInput
                            title="AI Name"
                            value={s.ai.aiName}
                            onChange={(v: string) => {
                                s.ai.aiName = v;
                            }}
                        />
                        <FormInput
                            title="Personality"
                            value={s.ai.personality}
                            onChange={(v: string) => {
                                s.ai.personality = v;
                            }}
                        />
                        <FormInput
                            title="Backstory"
                            value={s.ai.backstory}
                            onChange={(v: string) => {
                                s.ai.backstory = v;
                            }}
                        />
                        <FormInput
                            title="Rules"
                            value={s.ai.rules}
                            onChange={(v: string) => {
                                s.ai.rules = v;
                            }}
                        />
                    </FormSection>

                    <FormSection title="Targeting (Comma-Separated IDs)">
                        <FormInput
                            title="Enabled Channels (Mention)"
                            value={s.ai.enabledChannels.join(", ")}
                            placeholder="Channel IDs..."
                            onChange={(v: string) => {
                                s.ai.enabledChannels = parseCsvList(v);
                            }}
                        />
                        <FormInput
                            title="Free-Will Channels (Always Reply)"
                            value={s.ai.freeWillChannels.join(", ")}
                            placeholder="Channel IDs..."
                            onChange={(v: string) => {
                                s.ai.freeWillChannels = parseCsvList(v);
                            }}
                        />
                        <FormInput
                            title="Enabled Servers (Mention)"
                            value={s.ai.enabledServers.join(", ")}
                            placeholder="Guild IDs..."
                            onChange={(v: string) => {
                                s.ai.enabledServers = parseCsvList(v);
                            }}
                        />
                        <FormInput
                            title="DM User IDs"
                            value={s.ai.dmUsers.join(", ")}
                            placeholder="User IDs..."
                            onChange={(v: string) => {
                                s.ai.dmUsers = parseCsvList(v);
                            }}
                        />
                        <FormInput
                            title="Blocked User IDs"
                            value={s.ai.blockedUsers.join(", ")}
                            placeholder="User IDs..."
                            onChange={(v: string) => {
                                s.ai.blockedUsers = parseCsvList(v);
                            }}
                        />
                    </FormSection>

                    <FormSection title="Providers & Keys">
                        <FormInput
                            title="Chat Completions Endpoint"
                            value={s.ai.endpoint}
                            onChange={(v: string) => {
                                s.ai.endpoint = v;
                            }}
                        />
                        <FormInput
                            title="Chat Model"
                            value={s.ai.model}
                            onChange={(v: string) => {
                                s.ai.model = v;
                            }}
                        />
                        <FormInput
                            title="Chat API Key (optional)"
                            value={s.ai.apiKey}
                            placeholder="Bearer token if required"
                            onChange={(v: string) => {
                                s.ai.apiKey = v;
                            }}
                        />
                        <FormInput
                            title="Nvidia SD3 API Key (/chrolo-img)"
                            value={s.ai.nvidiaApiKey}
                            placeholder="nvapi-..."
                            onChange={(v: string) => {
                                s.ai.nvidiaApiKey = v;
                            }}
                        />
                        <ActionButton
                            title="Clear AI Chat History"
                            danger
                            onPress={() => {
                                s.ai.history = {};
                                showToast("AI conversation history cleared");
                            }}
                        />
                    </FormSection>
                </>
            )}

            {tab === "rpc" && (
                <>
                    <FormSection title="Rich Presence">
                        <FormSwitchRow
                            label="Enable Custom RPC"
                            subLabel="Dispatches LOCAL_ACTIVITY_UPDATE inside Discord."
                            value={s.rpc.enabled}
                            onValueChange={(v: boolean) => {
                                s.rpc.enabled = v;
                                if (v) startRpcLoop();
                                else {
                                    stopRpcLoop();
                                    clearRpc();
                                }
                            }}
                        />
                        <FormSwitchRow
                            label="Game Spoofing Mode"
                            subLabel={`Active game: ${s.rpc.selectedGame}`}
                            value={s.rpc.gameSpoofing}
                            onValueChange={(v: boolean) => {
                                s.rpc.gameSpoofing = v;
                                if (s.rpc.enabled) applyRpc();
                            }}
                        />
                        {s.rpc.gameSpoofing ? (
                            <View style={{ paddingHorizontal: 12, paddingVertical: 6 }}>
                                {Object.entries(SPOOF_GAMES).map(([key, g]) => (
                                    <FormRow
                                        key={key}
                                        label={g.name}
                                        subLabel={s.rpc.selectedGame === key ? "Selected" : "Tap to select"}
                                        onPress={() => {
                                            s.rpc.selectedGame = key;
                                            if (s.rpc.enabled) applyRpc();
                                            showToast(`Selected ${g.name}`);
                                        }}
                                    />
                                ))}
                            </View>
                        ) : (
                            <>
                                <FormInput
                                    title="Activity Name"
                                    value={s.rpc.name}
                                    onChange={(v: string) => {
                                        s.rpc.name = v;
                                    }}
                                />
                                <FormInput
                                    title="Application ID (optional)"
                                    value={s.rpc.applicationId}
                                    onChange={(v: string) => {
                                        s.rpc.applicationId = v;
                                    }}
                                />
                                <FormInput
                                    title="Details"
                                    value={s.rpc.details}
                                    onChange={(v: string) => {
                                        s.rpc.details = v;
                                    }}
                                />
                                <FormInput
                                    title="State"
                                    value={s.rpc.state}
                                    onChange={(v: string) => {
                                        s.rpc.state = v;
                                    }}
                                />
                                <FormInput
                                    title="Large Image URL / Asset Key"
                                    value={s.rpc.largeImage}
                                    onChange={(v: string) => {
                                        s.rpc.largeImage = v;
                                    }}
                                />
                                <FormInput
                                    title="Button 1 Label"
                                    value={s.rpc.button1Text}
                                    onChange={(v: string) => {
                                        s.rpc.button1Text = v;
                                    }}
                                />
                                <FormInput
                                    title="Button 1 URL"
                                    value={s.rpc.button1Url}
                                    onChange={(v: string) => {
                                        s.rpc.button1Url = v;
                                    }}
                                />
                            </>
                        )}
                        <ActionButton
                            title="Apply RPC Now"
                            onPress={() => {
                                s.rpc.enabled = true;
                                startRpcLoop();
                                applyRpc();
                                showToast("RPC applied");
                            }}
                        />
                        <ActionButton
                            title="Clear RPC"
                            danger
                            onPress={() => {
                                s.rpc.enabled = false;
                                stopRpcLoop();
                                clearRpc();
                                showToast("RPC cleared");
                            }}
                        />
                    </FormSection>
                </>
            )}

            {tab === "tools" && (
                <>
                    <FormSection title="Discord Quest Auto-Completer">
                        <FormRow
                            label="Status"
                            subLabel={questRunner.running ? "Running..." : "Idle"}
                        />
                        <ActionButton
                            title={questRunner.running ? "Quest Runner Active..." : "Start Active Quests"}
                            onPress={() => {
                                if (!questRunner.running) questRunner.runAllValid();
                            }}
                        />
                        <ActionButton
                            title="Stop Quest Runner"
                            danger
                            onPress={() => questRunner.stopAll()}
                        />
                        {questRunner.logs.length > 0 && (
                            <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
                                <Codeblock>{questRunner.logs.slice(0, 12).join("\n")}</Codeblock>
                            </View>
                        )}
                    </FormSection>

                    <FormSection title="Server Cloner">
                        <FormInput
                            title="Source Guild ID"
                            value={cloneSrc}
                            placeholder="Guild ID to copy from"
                            onChange={setCloneSrc}
                        />
                        <FormInput
                            title="Target Guild ID"
                            value={cloneDst}
                            placeholder="Guild ID to overwrite"
                            onChange={setCloneDst}
                        />
                        <FormSwitchRow
                            label="Delete Existing Target Channels"
                            value={cloneDelCh}
                            onValueChange={setCloneDelCh}
                        />
                        <FormSwitchRow
                            label="Delete Existing Target Roles"
                            value={cloneDelRoles}
                            onValueChange={setCloneDelRoles}
                        />
                        <FormSwitchRow
                            label="Clone Emojis"
                            value={cloneEmojis}
                            onValueChange={setCloneEmojis}
                        />
                        <FormSwitchRow
                            label="Clone Server Name & Icon"
                            value={cloneInfo}
                            onValueChange={setCloneInfo}
                        />
                        <ActionButton
                            title={serverCloner.running ? "Cloning in Progress..." : "Start Server Clone"}
                            onPress={() => {
                                if (!cloneSrc.trim() || !cloneDst.trim()) {
                                    showToast("Enter both Source and Target Guild IDs");
                                    return;
                                }
                                serverCloner
                                    .cloneServer(cloneSrc.trim(), cloneDst.trim(), {
                                        deleteChannels: cloneDelCh,
                                        deleteRoles: cloneDelRoles,
                                        cloneEmojis,
                                        updateInfo: cloneInfo,
                                    })
                                    .then((msg) => showToast(msg))
                                    .catch((e) => showToast(`Clone failed: ${e?.message || e}`));
                            }}
                        />
                        <ActionButton
                            title="Stop Cloner"
                            danger
                            onPress={() => serverCloner.stop()}
                        />
                        {serverCloner.logs.length > 0 && (
                            <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
                                <Codeblock>{serverCloner.logs.slice(0, 15).join("\n")}</Codeblock>
                            </View>
                        )}
                    </FormSection>
                </>
            )}

            {tab === "auto" && (
                <>
                    <FormSection title="Clipboard Snippets (/chrolo-clip)">
                        <FormInput
                            title="Trigger Key"
                            value={clipKey}
                            placeholder="e.g. rules"
                            onChange={setClipKey}
                        />
                        <FormInput
                            title="Response Text"
                            value={clipVal}
                            placeholder="Text to send..."
                            onChange={setClipVal}
                        />
                        <ActionButton
                            title="Save Clipboard Snippet"
                            onPress={() => {
                                if (!clipKey.trim() || !clipVal.trim()) return;
                                s.clipboard.triggers[clipKey.trim()] = clipVal;
                                setClipKey("");
                                setClipVal("");
                                showToast("Snippet saved");
                            }}
                        />
                        {Object.entries(s.clipboard.triggers).map(([k, v]: [string, any]) => (
                            <FormRow
                                key={k}
                                label={k}
                                subLabel={`${String(v).slice(0, 60)} (tap to delete)`}
                                onPress={() => {
                                    delete s.clipboard.triggers[k];
                                    showToast(`Deleted ${k}`);
                                }}
                            />
                        ))}
                    </FormSection>

                    <FormSection title="Auto-Reactions">
                        <FormSwitchRow
                            label="Global Auto-Reactions"
                            value={s.reactions.global}
                            onValueChange={(v: boolean) => {
                                s.reactions.global = v;
                            }}
                        />
                        <FormInput
                            title="Text Trigger (or User ID)"
                            value={reactTrigger}
                            placeholder="keyword or user ID"
                            onChange={setReactTrigger}
                        />
                        <FormInput
                            title="Emoji (unicode or <:name:id>)"
                            value={reactEmoji}
                            placeholder="🔥"
                            onChange={setReactEmoji}
                        />
                        <ActionButton
                            title="Add Text Reaction Trigger"
                            onPress={() => {
                                if (!reactTrigger.trim() || !reactEmoji.trim()) return;
                                const list = s.reactions.textTriggers[reactTrigger.trim()] || [];
                                list.push(reactEmoji.trim());
                                s.reactions.textTriggers[reactTrigger.trim()] = list;
                                setReactTrigger("");
                                setReactEmoji("");
                                showToast("Added text trigger");
                            }}
                        />
                        <ActionButton
                            title="Add User ID Reaction Trigger"
                            onPress={() => {
                                if (!reactTrigger.trim() || !reactEmoji.trim()) return;
                                const list = s.reactions.userTriggers[reactTrigger.trim()] || [];
                                list.push(reactEmoji.trim());
                                s.reactions.userTriggers[reactTrigger.trim()] = list;
                                setReactTrigger("");
                                setReactEmoji("");
                                showToast("Added user trigger");
                            }}
                        />
                        {Object.entries(s.reactions.textTriggers).map(([k, list]: [string, any]) => (
                            <FormRow
                                key={`txt-${k}`}
                                label={`Text: "${k}"`}
                                subLabel={`${(list || []).join(" ")} (tap to remove)`}
                                onPress={() => {
                                    delete s.reactions.textTriggers[k];
                                }}
                            />
                        ))}
                        {Object.entries(s.reactions.userTriggers).map(([k, list]: [string, any]) => (
                            <FormRow
                                key={`usr-${k}`}
                                label={`User: ${k}`}
                                subLabel={`${(list || []).join(" ")} (tap to remove)`}
                                onPress={() => {
                                    delete s.reactions.userTriggers[k];
                                }}
                            />
                        ))}
                    </FormSection>

                    <FormSection title="Auto-Message Timers">
                        <FormInput
                            title="Channel ID"
                            value={autoCh}
                            onChange={setAutoCh}
                        />
                        <FormInput
                            title="Message"
                            value={autoMsgText}
                            onChange={setAutoMsgText}
                        />
                        <FormInput
                            title="Interval (minutes)"
                            value={autoInterval}
                            onChange={setAutoInterval}
                        />
                        <ActionButton
                            title="Add Repeating Message"
                            onPress={() => {
                                const mins = parseInt(autoInterval, 10) || 30;
                                if (!autoCh.trim() || !autoMsgText.trim()) return;
                                s.autoMsg.push({
                                    id: Date.now().toString(),
                                    channelId: autoCh.trim(),
                                    message: autoMsgText,
                                    interval: mins,
                                    unit: "minute",
                                });
                                syncSchedulers();
                                setAutoMsgText("");
                                showToast("Auto-message scheduled");
                            }}
                        />
                        {s.autoMsg.map((item: any) => (
                            <FormRow
                                key={item.id}
                                label={`#${item.channelId} every ${item.interval} ${item.unit}(s)`}
                                subLabel={`${item.message.slice(0, 50)} (tap to remove)`}
                                onPress={() => {
                                    s.autoMsg = s.autoMsg.filter((x: any) => x.id !== item.id);
                                    syncSchedulers();
                                }}
                            />
                        ))}
                    </FormSection>

                    <FormSection title="Channel Mirror">
                        <FormInput
                            title="Source Channel ID"
                            value={mirrorSrc}
                            onChange={setMirrorSrc}
                        />
                        <FormInput
                            title="Target Channel ID (if no webhook)"
                            value={mirrorDst}
                            onChange={setMirrorDst}
                        />
                        <FormInput
                            title="Webhook URL (optional)"
                            value={mirrorWebhook}
                            onChange={setMirrorWebhook}
                        />
                        <ActionButton
                            title="Save Mirror Rule"
                            onPress={() => {
                                if (!mirrorSrc.trim() || (!mirrorDst.trim() && !mirrorWebhook.trim())) return;
                                s.mirrors[mirrorSrc.trim()] = {
                                    sourceId: mirrorSrc.trim(),
                                    targetId: mirrorDst.trim(),
                                    mode: mirrorWebhook.trim() ? "webhook" : "channel",
                                    webhook: mirrorWebhook.trim() || undefined,
                                };
                                setMirrorSrc("");
                                setMirrorDst("");
                                setMirrorWebhook("");
                                showToast("Mirror added");
                            }}
                        />
                        {Object.entries(s.mirrors).map(([src, r]: [string, any]) => (
                            <FormRow
                                key={src}
                                label={`${src} -> ${r.mode === "webhook" ? "Webhook" : r.targetId}`}
                                subLabel="Tap to delete mirror"
                                onPress={() => {
                                    delete s.mirrors[src];
                                }}
                            />
                        ))}
                    </FormSection>

                    <FormSection title="Text Welcomer">
                        <FormInput
                            title="Guild ID"
                            value={welcomeGuild}
                            onChange={setWelcomeGuild}
                        />
                        <FormInput
                            title="Welcome Channel ID"
                            value={welcomeCh}
                            onChange={setWelcomeCh}
                        />
                        <FormInput
                            title="Message ({user}, {server}, {count})"
                            value={welcomeText}
                            onChange={setWelcomeText}
                        />
                        <ActionButton
                            title="Save Welcomer"
                            onPress={() => {
                                if (!welcomeGuild.trim() || !welcomeCh.trim()) return;
                                s.welcomer[welcomeGuild.trim()] = {
                                    channelId: welcomeCh.trim(),
                                    textMessage: welcomeText,
                                };
                                showToast("Welcomer saved");
                            }}
                        />
                        {Object.entries(s.welcomer).map(([gid, w]: [string, any]) => (
                            <FormRow
                                key={gid}
                                label={`Guild ${gid} -> #${w.channelId}`}
                                subLabel={`${w.textMessage} (tap to remove)`}
                                onPress={() => {
                                    delete s.welcomer[gid];
                                }}
                            />
                        ))}
                    </FormSection>
                    <FormDivider />
                </>
            )}
        </ScrollView>
    );
}
