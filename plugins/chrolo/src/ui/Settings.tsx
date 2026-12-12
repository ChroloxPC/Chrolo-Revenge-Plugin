import { React, ReactNative } from "@vendetta/metro/common";
import { useProxy } from "@vendetta/storage";
import { Codeblock } from "@vendetta/ui/components";
import { showToast } from "@vendetta/ui/toasts";
import { AiModelEndpoint, AiProviderId, getStorage } from "../lib/storage";
import {
    ACTIVITY_TYPES,
    applyRpc,
    clearRpc,
    PLATFORM_TAGS,
    SPOOF_APPS,
    SPOOF_GAMES,
    startRpcLoop,
    stopRpcLoop,
} from "../modules/rpc";
import { questRunner } from "../modules/quests";
import { serverCloner } from "../modules/cloner";
import { syncSchedulers } from "../modules/automation";
import { AI_PROVIDERS, discoverModels, generateNvidiaImage, pickPreferredModel, sendAiPromptToChannel, testAiTier, testModelEntry } from "../modules/ai";
import { DetectedGuild, getDetectedGuilds } from "../lib/discord";

const { ScrollView, View, Text, TouchableOpacity, TextInput, Image, Animated } = ReactNative;

type TabKey = "general" | "rpc" | "ai" | "tools" | "auto";

const TABS: Array<{ key: TabKey; label: string }> = [
    { key: "general", label: "General" },
    { key: "rpc", label: "RPC Studio" },
    { key: "ai", label: "AI Studio" },
    { key: "tools", label: "Quests & Clone" },
    { key: "auto", label: "Automation" },
];

const COLORS = {
    cardBg: "#1E1F26",
    cardBorder: "rgba(255,255,255,0.08)",
    inputBg: "#14151A",
    inputBorder: "rgba(255,255,255,0.12)",
    accent: "#5865F2",
    accentSoft: "rgba(88,101,242,0.18)",
    green: "#23A55A",
    danger: "#DA373C",
    amber: "#F0B232",
    text: "#F2F3F5",
    muted: "#949BA4",
};

function SectionCard({
    title,
    accent = COLORS.accent,
    subtitle,
    children,
}: {
    title: string;
    accent?: string;
    subtitle?: string;
    children?: any;
}) {
    return (
        <View
            style={{
                backgroundColor: COLORS.cardBg,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: COLORS.cardBorder,
                marginHorizontal: 12,
                marginBottom: 12,
                padding: 14,
            }}
        >
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: subtitle ? 4 : 10 }}>
                <View
                    style={{
                        width: 4,
                        height: 16,
                        borderRadius: 2,
                        backgroundColor: accent,
                        marginRight: 8,
                    }}
                />
                <Text style={{ color: COLORS.text, fontWeight: "700", fontSize: 15 }}>{title}</Text>
            </View>
            {subtitle ? (
                <Text style={{ color: COLORS.muted, fontSize: 12, marginBottom: 10 }}>{subtitle}</Text>
            ) : null}
            {children}
        </View>
    );
}

function ToggleRow({
    label,
    subLabel,
    value,
    onValueChange,
    accent = COLORS.accent,
}: {
    label: string;
    subLabel?: string;
    value: boolean;
    onValueChange: (next: boolean) => void;
    accent?: string;
}) {
    const [checked, setChecked] = React.useState(Boolean(value));
    const anim = React.useRef(new Animated.Value(value ? 1 : 0)).current;

    React.useEffect(() => {
        const next = Boolean(value);
        setChecked(next);
        Animated.timing(anim, {
            toValue: next ? 1 : 0,
            duration: 160,
            useNativeDriver: false,
        }).start();
    }, [value]);

    const handlePress = () => {
        const next = !checked;
        setChecked(next);
        Animated.timing(anim, {
            toValue: next ? 1 : 0,
            duration: 160,
            useNativeDriver: false,
        }).start();
        onValueChange(next);
    };

    const translateX = anim.interpolate({
        inputRange: [0, 1],
        outputRange: [2, 22],
    });
    const trackBg = anim.interpolate({
        inputRange: [0, 1],
        outputRange: ["#4E5058", accent],
    });

    return (
        <TouchableOpacity
            activeOpacity={0.75}
            onPress={handlePress}
            style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 10,
                borderBottomWidth: 1,
                borderBottomColor: "rgba(255,255,255,0.05)",
            }}
        >
            <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: "600" }}>{label}</Text>
                {subLabel ? (
                    <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>{subLabel}</Text>
                ) : null}
            </View>
            <Animated.View
                style={{
                    width: 46,
                    height: 26,
                    borderRadius: 13,
                    backgroundColor: trackBg,
                    justifyContent: "center",
                }}
            >
                <Animated.View
                    style={{
                        width: 22,
                        height: 22,
                        borderRadius: 11,
                        backgroundColor: "#FFFFFF",
                        transform: [{ translateX }],
                    }}
                />
            </Animated.View>
        </TouchableOpacity>
    );
}

function FieldInput({
    label,
    value,
    placeholder,
    onChange,
    keyboardType = "default",
    multiline = false,
}: {
    label: string;
    value: string;
    placeholder?: string;
    onChange: (text: string) => void;
    keyboardType?: "default" | "numeric";
    multiline?: boolean;
}) {
    const initial = value ?? "";
    const [local, setLocal] = React.useState(initial);
    const lastPropRef = React.useRef(initial);
    const lastWrittenRef = React.useRef(initial);

    React.useEffect(() => {
        const propVal = value ?? "";
        if (propVal !== lastPropRef.current) {
            lastPropRef.current = propVal;
            if (propVal !== lastWrittenRef.current) {
                lastWrittenRef.current = propVal;
                setLocal(propVal);
            }
        }
    }, [value]);

    return (
        <View style={{ marginBottom: 10 }}>
            <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "600", marginBottom: 5 }}>{label}</Text>
            <TextInput
                value={local}
                editable={true}
                placeholder={placeholder || ""}
                placeholderTextColor="#5C606B"
                keyboardType={keyboardType}
                multiline={multiline}
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={(next: string) => {
                    lastWrittenRef.current = next;
                    setLocal(next);
                    onChange(next);
                }}
                style={{
                    backgroundColor: COLORS.inputBg,
                    color: COLORS.text,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: COLORS.inputBorder,
                    paddingHorizontal: 12,
                    paddingVertical: multiline ? 10 : 8,
                    fontSize: 14,
                    minHeight: multiline ? 68 : 40,
                }}
            />
        </View>
    );
}

function ChipRow({
    label,
    options,
    selected,
    onSelect,
}: {
    label?: string;
    options: Array<{ value: any; label: string }>;
    selected: any;
    onSelect: (val: any) => void;
}) {
    return (
        <View style={{ marginBottom: 10 }}>
            {label ? (
                <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "600", marginBottom: 6 }}>{label}</Text>
            ) : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {options.map((opt) => {
                    const active = selected === opt.value;
                    return (
                        <TouchableOpacity
                            key={String(opt.value)}
                            onPress={() => onSelect(opt.value)}
                            style={{
                                paddingHorizontal: 12,
                                paddingVertical: 6,
                                borderRadius: 16,
                                backgroundColor: active ? COLORS.accent : COLORS.inputBg,
                                borderWidth: 1,
                                borderColor: active ? COLORS.accent : COLORS.inputBorder,
                            }}
                        >
                            <Text style={{ color: active ? "#FFFFFF" : COLORS.muted, fontSize: 12, fontWeight: "700" }}>
                                {opt.label}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </View>
        </View>
    );
}

function ActionButton({
    title,
    onPress,
    color = COLORS.accent,
}: {
    title: string;
    onPress: () => void;
    color?: string;
}) {
    return (
        <TouchableOpacity
            activeOpacity={0.8}
            onPress={onPress}
            style={{
                backgroundColor: color,
                paddingVertical: 11,
                paddingHorizontal: 14,
                borderRadius: 10,
                alignItems: "center",
                marginTop: 6,
            }}
        >
            <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14 }}>{title}</Text>
        </TouchableOpacity>
    );
}

function ListItemRow({
    title,
    subtitle,
    onPress,
}: {
    title: string;
    subtitle?: string;
    onPress: () => void;
}) {
    return (
        <TouchableOpacity
            onPress={onPress}
            style={{
                backgroundColor: COLORS.inputBg,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: COLORS.cardBorder,
                paddingHorizontal: 12,
                paddingVertical: 9,
                marginTop: 6,
            }}
        >
            <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: "600" }}>{title}</Text>
            {subtitle ? <Text style={{ color: COLORS.muted, fontSize: 11, marginTop: 2 }}>{subtitle}</Text> : null}
        </TouchableOpacity>
    );
}

function StatusPill({ label, active }: { label: string; active: boolean }) {
    return (
        <View
            style={{
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 12,
                backgroundColor: active ? "rgba(35,165,90,0.22)" : "rgba(255,255,255,0.08)",
                borderWidth: 1,
                borderColor: active ? COLORS.green : "rgba(255,255,255,0.1)",
            }}
        >
            <Text style={{ color: active ? "#57F287" : COLORS.muted, fontSize: 11, fontWeight: "700" }}>
                {label}
            </Text>
        </View>
    );
}

function parseCsvList(raw: string): string[] {
    return raw
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
}

function ModelDiscoveryPanel({
    tier,
    provider,
    baseUrl,
    apiKey,
    activeModel,
    onSelectActive,
    onAddAllToPool,
}: {
    tier: "fast" | "deep";
    provider: AiProviderId;
    baseUrl: string;
    apiKey: string;
    activeModel: string;
    onSelectActive: (modelId: string) => void;
    onAddAllToPool: (modelIds: string[]) => number;
}) {
    const [loading, setLoading] = React.useState(false);
    const [models, setModels] = React.useState<string[]>([]);
    const [showList, setShowList] = React.useState(false);
    const [filter, setFilter] = React.useState("");
    const [errMsg, setErrMsg] = React.useState("");

    const runFetch = () => {
        if (loading) return;
        setLoading(true);
        setErrMsg("");
        discoverModels(provider, baseUrl, apiKey)
            .then((list) => {
                setModels(list);
                showToast(`Fetched ${list.length} available model(s)`);
            })
            .catch((e) => {
                const msg = String(e?.message || e);
                setErrMsg(msg);
                showToast(msg.slice(0, 80));
            })
            .finally(() => setLoading(false));
    };

    const filtered = models.filter(
        (m) => !filter.trim() || m.toLowerCase().includes(filter.trim().toLowerCase())
    );
    const tierLabel = tier === "fast" ? "Fast" : "Deep";

    return (
        <View
            style={{
                backgroundColor: COLORS.inputBg,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: COLORS.cardBorder,
                padding: 12,
                marginTop: 8,
                marginBottom: 8,
            }}
        >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: "700" }}>
                    Model Discovery ({tierLabel})
                </Text>
                {models.length > 0 && (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Text style={{ color: "#57F287", fontSize: 11, fontWeight: "700" }}>
                            {models.length} ready
                        </Text>
                        <TouchableOpacity
                            onPress={runFetch}
                            style={{
                                paddingHorizontal: 10,
                                paddingVertical: 4,
                                borderRadius: 10,
                                backgroundColor: "rgba(14,165,233,0.22)",
                                borderWidth: 1,
                                borderColor: "#0EA5E9",
                            }}
                        >
                            <Text style={{ color: "#38BDF8", fontSize: 11, fontWeight: "700" }}>
                                {loading ? "Refreshing..." : "Refresh"}
                            </Text>
                        </TouchableOpacity>
                    </View>
                )}
            </View>

            {models.length === 0 ? (
                <ActionButton
                    title={loading ? "Fetching Available Models..." : "Fetch Available Models"}
                    color="#0EA5E9"
                    onPress={runFetch}
                />
            ) : (
                <>
                    <ActionButton
                        title={`Add All ${models.length} Available Models to ${tierLabel} Pool`}
                        color="#23A55A"
                        onPress={() => {
                            const added = onAddAllToPool(models);
                            showToast(
                                added > 0
                                    ? `Added ${added} model(s) to ${tierLabel} pool`
                                    : `All ${models.length} models already in ${tierLabel} pool`
                            );
                        }}
                    />
                    <TouchableOpacity
                        onPress={() => setShowList(!showList)}
                        style={{ alignItems: "center", paddingTop: 8, paddingBottom: 2 }}
                    >
                        <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "600" }}>
                            {showList ? "Hide Model List ▲" : `Pick Individual Model (${models.length}) ▼`}
                        </Text>
                    </TouchableOpacity>
                </>
            )}

            {errMsg ? (
                <Text style={{ color: "#F87171", fontSize: 11, marginTop: 6 }}>{errMsg}</Text>
            ) : null}

            {models.length > 0 && showList && (
                <View style={{ marginTop: 8 }}>
                    <FieldInput
                        label="Filter Models"
                        value={filter}
                        placeholder="Search e.g. flash, gpt, claude..."
                        onChange={setFilter}
                    />
                    <View style={{ gap: 6 }}>
                        {filtered.slice(0, 25).map((m) => {
                            const isActive = activeModel === m;
                            return (
                                <TouchableOpacity
                                    key={m}
                                    onPress={() => {
                                        onSelectActive(m);
                                        showToast(`Selected ${m}`);
                                    }}
                                    style={{
                                        paddingHorizontal: 10,
                                        paddingVertical: 8,
                                        borderRadius: 8,
                                        backgroundColor: isActive ? COLORS.accentSoft : COLORS.cardBg,
                                        borderWidth: 1,
                                        borderColor: isActive ? COLORS.accent : COLORS.cardBorder,
                                    }}
                                >
                                    <Text
                                        numberOfLines={1}
                                        style={{ color: isActive ? "#FFFFFF" : COLORS.text, fontSize: 12, fontWeight: "600" }}
                                    >
                                        {m}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </View>
            )}
        </View>
    );
}

function ConnectedModelsPanel({
    tier,
    models,
    onAddCurrent,
    onClearAll,
    onToggle,
    onRemove,
    onTest,
}: {
    tier: "fast" | "deep";
    models: AiModelEndpoint[];
    onAddCurrent: () => void;
    onClearAll: () => void;
    onToggle: (id: string) => void;
    onRemove: (id: string) => void;
    onTest: (entry: AiModelEndpoint) => void;
}) {
    const [expanded, setExpanded] = React.useState(false);
    const tierLabel = tier === "fast" ? "Fast" : "Deep";
    const activeCount = models.filter((m) => m.enabled).length;
    const visibleModels = expanded ? models : models.slice(0, 4);

    return (
        <View style={{ marginTop: 6 }}>
            <ActionButton
                title={`+ Add Current Model to ${tierLabel} Pool`}
                color="#5865F2"
                onPress={onAddCurrent}
            />
            {models.length > 0 && (
                <View style={{ marginTop: 10, gap: 8 }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                        <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "700" }}>
                            {tierLabel} Pool: {activeCount}/{models.length} active
                        </Text>
                        <TouchableOpacity
                            onPress={onClearAll}
                            style={{
                                paddingHorizontal: 10,
                                paddingVertical: 4,
                                borderRadius: 8,
                                backgroundColor: "rgba(218,55,60,0.22)",
                            }}
                        >
                            <Text style={{ color: "#F87171", fontSize: 11, fontWeight: "700" }}>Clear Pool</Text>
                        </TouchableOpacity>
                    </View>
                    {visibleModels.map((item) => (
                        <View
                            key={item.id}
                            style={{
                                backgroundColor: COLORS.inputBg,
                                borderRadius: 10,
                                borderWidth: 1,
                                borderColor: item.enabled ? "rgba(35,165,90,0.45)" : COLORS.cardBorder,
                                padding: 10,
                            }}
                        >
                            <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: "700" }}>
                                {item.provider}:{item.modelId}
                            </Text>
                            <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 11, marginTop: 2 }}>
                                {item.baseUrl || "Default Base URL"} • {item.apiKey ? "Custom Key" : "Inherited/No Key"}
                            </Text>
                            <View style={{ flexDirection: "row", gap: 6, marginTop: 8 }}>
                                <TouchableOpacity
                                    onPress={() => onToggle(item.id)}
                                    style={{
                                        paddingHorizontal: 10,
                                        paddingVertical: 5,
                                        borderRadius: 8,
                                        backgroundColor: item.enabled ? "rgba(35,165,90,0.22)" : "rgba(255,255,255,0.08)",
                                    }}
                                >
                                    <Text style={{ color: item.enabled ? "#57F287" : COLORS.muted, fontSize: 11, fontWeight: "700" }}>
                                        {item.enabled ? "ON" : "OFF"}
                                    </Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={() => onTest(item)}
                                    style={{
                                        paddingHorizontal: 10,
                                        paddingVertical: 5,
                                        borderRadius: 8,
                                        backgroundColor: COLORS.accentSoft,
                                    }}
                                >
                                    <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>Test</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={() => onRemove(item.id)}
                                    style={{
                                        paddingHorizontal: 10,
                                        paddingVertical: 5,
                                        borderRadius: 8,
                                        backgroundColor: "rgba(218,55,60,0.22)",
                                    }}
                                >
                                    <Text style={{ color: "#F87171", fontSize: 11, fontWeight: "700" }}>Remove</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    ))}
                    {models.length > 4 && (
                        <TouchableOpacity
                            onPress={() => setExpanded(!expanded)}
                            style={{ alignItems: "center", paddingVertical: 4 }}
                        >
                            <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "600" }}>
                                {expanded ? "Show Fewer ▲" : `Show All ${models.length} Connected Models ▼`}
                            </Text>
                        </TouchableOpacity>
                    )}
                </View>
            )}
        </View>
    );
}

function ServerTargetAndImagePanel({
    onAddChannelAlways,
    onAddChannelMention,
    onAddServerMention,
}: {
    onAddChannelAlways: (channelId: string, label: string) => void;
    onAddChannelMention: (channelId: string, label: string) => void;
    onAddServerMention: (guildId: string, label: string) => void;
}) {
    const [guilds, setGuilds] = React.useState<DetectedGuild[]>([]);
    const [scanned, setScanned] = React.useState(false);
    const [filter, setFilter] = React.useState("");
    const [selectedGuildId, setSelectedGuildId] = React.useState("");
    const [selectedChannelId, setSelectedChannelId] = React.useState("");
    const [targetChannelId, setTargetChannelId] = React.useState("");
    const [prompt, setPrompt] = React.useState("");
    const [busy, setBusy] = React.useState<"ai" | "img" | null>(null);
    const [status, setStatus] = React.useState("");

    const detect = () => {
        const list = getDetectedGuilds();
        setGuilds(list);
        setScanned(true);
        if (list.length === 0) {
            setStatus("No joined servers found in Discord cache yet. Open a server first, then tap Detect.");
            showToast("No servers detected");
            return;
        }
        const keepGuild = list.find((g) => g.id === selectedGuildId) || list[0];
        setSelectedGuildId(keepGuild.id);
        const preferredCh =
            keepGuild.channels.find((c) => c.id === selectedChannelId) || keepGuild.channels[0];
        if (preferredCh) {
            setSelectedChannelId(preferredCh.id);
            setTargetChannelId(preferredCh.id);
        }
        showToast(`Detected ${list.length} servers`);
    };

    const selectedGuild = guilds.find((g) => g.id === selectedGuildId) || null;
    const selectedChannel =
        selectedGuild?.channels.find((c) => c.id === selectedChannelId) || selectedGuild?.channels[0] || null;
    const filteredGuilds = guilds.filter(
        (g) => !filter.trim() || g.name.toLowerCase().includes(filter.trim().toLowerCase())
    );

    const pickGuild = (g: DetectedGuild) => {
        setSelectedGuildId(g.id);
        const defaultCh = g.channels[0]; // general is sorted first
        const nextId = defaultCh?.id || "";
        setSelectedChannelId(nextId);
        if (nextId) setTargetChannelId(nextId);
    };

    const pickChannel = (chId: string) => {
        setSelectedChannelId(chId);
        setTargetChannelId(chId);
    };

    const activeTargetId = targetChannelId.trim() || selectedChannel?.id || "";

    const handleSendAi = () => {
        if (!prompt.trim() || !activeTargetId) {
            showToast("Enter a message/prompt and target Channel ID");
            return;
        }
        setBusy("ai");
        setStatus(`Sending AI message to ${selectedChannel ? `#${selectedChannel.name}` : activeTargetId}...`);
        sendAiPromptToChannel(prompt, activeTargetId)
            .then((reply) => {
                setBusy(null);
                setStatus(`Sent AI reply: ${reply.slice(0, 120)}`);
                showToast("AI message sent");
            })
            .catch((e) => {
                setBusy(null);
                const msg = `Send AI failed: ${e?.message || e}`;
                setStatus(msg);
                showToast(msg);
            });
    };

    const handleSendImage = () => {
        if (!prompt.trim() || !activeTargetId) {
            showToast("Enter an image prompt and target Channel ID");
            return;
        }
        setBusy("img");
        setStatus(`Generating SD3 image for ${selectedChannel ? `#${selectedChannel.name}` : activeTargetId}...`);
        generateNvidiaImage(prompt, activeTargetId)
            .then(() => {
                setBusy(null);
                setStatus(`Image generated & sent to ${activeTargetId}`);
                showToast("Image sent!");
            })
            .catch((e) => {
                setBusy(null);
                const msg = `Image failed: ${e?.message || e}`;
                setStatus(msg);
                showToast(msg);
            });
    };

    return (
        <View
            style={{
                backgroundColor: "rgba(88,101,242,0.08)",
                borderWidth: 1,
                borderColor: "rgba(88,101,242,0.28)",
                borderRadius: 12,
                padding: 10,
                marginVertical: 10,
            }}
        >
            <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: "700", marginBottom: 4 }}>
                Server Detector, Direct AI Send & Image Target
            </Text>
            <Text style={{ color: COLORS.muted, fontSize: 11, marginBottom: 8 }}>
                Detect servers, auto-pick #general, add to AI auto-reply, or send AI text / Nvidia SD3 images directly.
            </Text>

            <ActionButton
                title={scanned ? `Refresh Detected Servers (${guilds.length})` : "Detect Servers & Channels"}
                color="#6366F1"
                onPress={detect}
            />

            {guilds.length > 0 && (
                <View style={{ marginTop: 8 }}>
                    {guilds.length > 6 && (
                        <FieldInput
                            label="Filter Servers"
                            value={filter}
                            placeholder="Type server name..."
                            onChange={setFilter}
                        />
                    )}
                    <ChipRow
                        label={`Select Server (${filteredGuilds.length})`}
                        options={filteredGuilds.slice(0, 20).map((g) => ({ value: g.id, label: g.name }))}
                        selected={selectedGuild?.id}
                        onSelect={(gid) => {
                            const found = guilds.find((g) => g.id === gid);
                            if (found) pickGuild(found);
                        }}
                    />
                    {selectedGuild && selectedGuild.channels.length > 0 && (
                        <ChipRow
                            label={`Text Channels in ${selectedGuild.name} (#general first)`}
                            options={selectedGuild.channels.slice(0, 20).map((c) => ({
                                value: c.id,
                                label: `#${c.name}`,
                            }))}
                            selected={selectedChannel?.id}
                            onSelect={pickChannel}
                        />
                    )}
                    {selectedGuild && (
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                            {selectedChannel && (
                                <>
                                    <TouchableOpacity
                                        onPress={() => onAddChannelAlways(selectedChannel.id, `#${selectedChannel.name}`)}
                                        style={{
                                            paddingHorizontal: 10,
                                            paddingVertical: 7,
                                            borderRadius: 8,
                                            backgroundColor: "rgba(35,165,90,0.25)",
                                            borderWidth: 1,
                                            borderColor: COLORS.green,
                                        }}
                                    >
                                        <Text style={{ color: "#86EFAC", fontSize: 11, fontWeight: "700" }}>
                                            {`+ Add #${selectedChannel.name} (Always Reply)`}
                                        </Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        onPress={() => onAddChannelMention(selectedChannel.id, `#${selectedChannel.name}`)}
                                        style={{
                                            paddingHorizontal: 10,
                                            paddingVertical: 7,
                                            borderRadius: 8,
                                            backgroundColor: "rgba(88,101,242,0.24)",
                                            borderWidth: 1,
                                            borderColor: COLORS.accent,
                                        }}
                                    >
                                        <Text style={{ color: "#C7D2FE", fontSize: 11, fontWeight: "700" }}>
                                            {`+ Add #${selectedChannel.name} (Mention)`}
                                        </Text>
                                    </TouchableOpacity>
                                </>
                            )}
                            <TouchableOpacity
                                onPress={() => onAddServerMention(selectedGuild.id, selectedGuild.name)}
                                style={{
                                    paddingHorizontal: 10,
                                    paddingVertical: 7,
                                    borderRadius: 8,
                                    backgroundColor: "rgba(168,85,247,0.24)",
                                    borderWidth: 1,
                                    borderColor: "#A855F7",
                                }}
                            >
                                <Text style={{ color: "#E9D5FF", fontSize: 11, fontWeight: "700" }}>
                                    {`+ Add Server "${selectedGuild.name}" (Mention)`}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    )}
                </View>
            )}

            <View style={{ marginTop: 6 }}>
                <FieldInput
                    label="Target Channel / DM ID (AI Send & Image Gen)"
                    value={targetChannelId}
                    placeholder="Pick a server channel above or paste Channel ID..."
                    onChange={setTargetChannelId}
                />
                {activeTargetId ? (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                        <TouchableOpacity
                            onPress={() => onAddChannelAlways(activeTargetId, activeTargetId)}
                            style={{
                                paddingHorizontal: 10,
                                paddingVertical: 6,
                                borderRadius: 8,
                                backgroundColor: "rgba(35,165,90,0.2)",
                                borderWidth: 1,
                                borderColor: "rgba(35,165,90,0.6)",
                            }}
                        >
                            <Text style={{ color: "#86EFAC", fontSize: 11, fontWeight: "700" }}>
                                + Add Target ID → Always Reply
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => onAddChannelMention(activeTargetId, activeTargetId)}
                            style={{
                                paddingHorizontal: 10,
                                paddingVertical: 6,
                                borderRadius: 8,
                                backgroundColor: "rgba(88,101,242,0.2)",
                                borderWidth: 1,
                                borderColor: "rgba(88,101,242,0.6)",
                            }}
                        >
                            <Text style={{ color: "#C7D2FE", fontSize: 11, fontWeight: "700" }}>
                                + Target ID → Mention Reply
                            </Text>
                        </TouchableOpacity>
                    </View>
                ) : null}
                <FieldInput
                    label="AI Message or Image Prompt"
                    value={prompt}
                    placeholder="Ask AI to say something or describe an image to send..."
                    multiline
                    onChange={setPrompt}
                />
                <View style={{ flexDirection: "row", gap: 8 }}>
                    <View style={{ flex: 1 }}>
                        <ActionButton
                            title={busy === "ai" ? "Sending AI..." : "Send AI Message"}
                            color="#8B5CF6"
                            onPress={handleSendAi}
                        />
                    </View>
                    <View style={{ flex: 1 }}>
                        <ActionButton
                            title={busy === "img" ? "Generating..." : "Generate Image"}
                            color="#EC4899"
                            onPress={handleSendImage}
                        />
                    </View>
                </View>
                {status ? (
                    <View style={{ marginTop: 8 }}>
                        <Codeblock>{status}</Codeblock>
                    </View>
                ) : null}
            </View>
        </View>
    );
}

export default function Settings() {
    const s = useProxy(getStorage());
    const [tab, setTab] = React.useState<TabKey>("general");
    const [, forceUpdate] = React.useReducer((x: number) => x + 1, 0);

    // Cloner local state
    const [cloneSrc, setCloneSrc] = React.useState("");
    const [cloneDst, setCloneDst] = React.useState("");
    const [cloneDelCh, setCloneDelCh] = React.useState(true);
    const [cloneDelRoles, setCloneDelRoles] = React.useState(true);
    const [cloneEmojis, setCloneEmojis] = React.useState(false);
    const [cloneInfo, setCloneInfo] = React.useState(false);

    // Automation local state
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
    const [aiTestOut, setAiTestOut] = React.useState("");

    React.useEffect(() => {
        const unsubQ = questRunner.subscribe(forceUpdate);
        const unsubC = serverCloner.subscribe(forceUpdate);
        return () => {
            unsubQ();
            unsubC();
        };
    }, []);

    const appendModelsToPool = (
        tier: "fast" | "deep",
        modelIds: string[],
        provider: AiProviderId,
        apiKey: string,
        baseUrl: string
    ): number => {
        const pool = tier === "fast" ? s.ai.fastModels : s.ai.deepModels;
        const existing = new Set(pool.map((m) => `${m.provider}|${m.modelId}|${m.baseUrl}|${m.apiKey}`));
        let added = 0;
        for (const modelId of modelIds) {
            const trimmed = modelId.trim();
            if (!trimmed) continue;
            const key = `${provider}|${trimmed}|${baseUrl}|${apiKey}`;
            if (existing.has(key)) continue;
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

    return (
        <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 32 }}
            keyboardShouldPersistTaps="handled"
        >
            {/* Stylish Header Banner */}
            <View
                style={{
                    margin: 12,
                    padding: 16,
                    borderRadius: 16,
                    backgroundColor: "#171A29",
                    borderWidth: 1,
                    borderColor: "rgba(88,101,242,0.45)",
                }}
            >
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <View>
                        <Text style={{ color: "#FFFFFF", fontSize: 20, fontWeight: "800", letterSpacing: 0.4 }}>
                            CHROLO
                        </Text>
                        <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>
                            Revenge Command & Automation Suite
                        </Text>
                    </View>
                    <StatusPill label={s.masterEnabled ? "ACTIVE" : "PAUSED"} active={s.masterEnabled} />
                </View>

                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
                    <StatusPill label={`AFK: ${s.afk.isOn ? "ON" : "OFF"}`} active={s.afk.isOn} />
                    <StatusPill label={`RPC: ${s.rpc.enabled ? "ON" : "OFF"}`} active={s.rpc.enabled} />
                    <StatusPill
                        label={`AI DM: ${s.ai.dmMode.toUpperCase()}`}
                        active={s.ai.dmMode !== "off"}
                    />
                    <StatusPill
                        label={`AI SRV: ${s.ai.serverMode.toUpperCase()}`}
                        active={s.ai.serverMode !== "off"}
                    />
                </View>
            </View>

            {/* Horizontal Pill Tabs */}
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}
            >
                {TABS.map((t) => {
                    const active = tab === t.key;
                    return (
                        <TouchableOpacity
                            key={t.key}
                            activeOpacity={0.8}
                            onPress={() => setTab(t.key)}
                            style={{
                                paddingHorizontal: 15,
                                paddingVertical: 8,
                                borderRadius: 20,
                                backgroundColor: active ? COLORS.accent : COLORS.cardBg,
                                borderWidth: 1,
                                borderColor: active ? COLORS.accent : COLORS.cardBorder,
                            }}
                        >
                            <Text style={{ color: active ? "#FFFFFF" : COLORS.muted, fontWeight: "700", fontSize: 13 }}>
                                {t.label}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>

            {tab === "general" && (
                <>
                    <SectionCard title="Core Controls">
                        <ToggleRow
                            label="Enable Chrolo"
                            subLabel="Master switch for chat handlers, AFK, AI, and automations."
                            value={s.masterEnabled}
                            onValueChange={(v) => {
                                s.masterEnabled = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Self-Only Chat Triggers"
                            subLabel="Only your own messages can trigger chat utilities (calc, currency, IP, embeds)."
                            value={s.allowSelfOnly}
                            onValueChange={(v) => {
                                s.allowSelfOnly = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Legacy Prefix Commands"
                            subLabel="Allows !ping, !say, and !<clipboard> alongside /chrolo-* slash commands."
                            value={s.utilities.chatPrefixCommands}
                            onValueChange={(v) => {
                                s.utilities.chatPrefixCommands = v;
                                forceUpdate();
                            }}
                        />
                        <View style={{ marginTop: 10 }}>
                            <FieldInput
                                label="Chat Prefix"
                                value={s.prefix}
                                placeholder="!"
                                onChange={(v) => {
                                    s.prefix = v || "!";
                                }}
                            />
                            {!s.allowSelfOnly && (
                                <FieldInput
                                    label="Allowed User IDs (comma separated)"
                                    value={s.allowedUsers.join(", ")}
                                    placeholder="123456789012345678"
                                    onChange={(v) => {
                                        s.allowedUsers = parseCsvList(v);
                                    }}
                                />
                            )}
                        </View>
                    </SectionCard>

                    <SectionCard title="Chat Utilities" accent="#00A8FC">
                        <ToggleRow
                            label="Auto Calculator"
                            subLabel="Evaluates math expressions like 25*(4+2) in chat."
                            value={s.utilities.calculator}
                            onValueChange={(v) => {
                                s.utilities.calculator = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Currency Converter"
                            subLabel="Converts phrases like '10 usd to inr' or '0.5 btc in usd'."
                            value={s.utilities.currency}
                            onValueChange={(v) => {
                                s.utilities.currency = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="IP Lookup"
                            subLabel="Replies to 'ip 1.1.1.1' with geolocation details."
                            value={s.utilities.ip}
                            onValueChange={(v) => {
                                s.utilities.ip = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Instagram Embed Fix"
                            subLabel="Replies with kkinstagram.com links for Instagram posts/reels."
                            value={s.utilities.igFix}
                            onValueChange={(v) => {
                                s.utilities.igFix = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="YouTube Embed Fix"
                            subLabel="Replies with koutube.com links for YouTube URLs."
                            value={s.utilities.ytFix}
                            onValueChange={(v) => {
                                s.utilities.ytFix = v;
                                forceUpdate();
                            }}
                        />
                    </SectionCard>

                    <SectionCard title="AFK Mode & Mention Logs" accent={COLORS.amber}>
                        <ToggleRow
                            label="AFK Auto-Reply"
                            subLabel="Auto-reply when mentioned or DMed (5 min cooldown per user)."
                            value={s.afk.isOn}
                            accent={COLORS.amber}
                            onValueChange={(v) => {
                                s.afk.isOn = v;
                                if (v) s.afk.startTime = Date.now();
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Log Mentions & DMs"
                            subLabel={`Stored logs: ${s.afk.logs.length}/50`}
                            value={s.afk.logsEnabled}
                            onValueChange={(v) => {
                                s.afk.logsEnabled = v;
                                forceUpdate();
                            }}
                        />
                        <View style={{ marginTop: 10 }}>
                            <FieldInput
                                label="AFK Reason"
                                value={s.afk.reason}
                                placeholder="I'm currently AFK."
                                onChange={(v) => {
                                    s.afk.reason = v;
                                }}
                            />
                        </View>
                        {s.afk.logs.length > 0 && (
                            <>
                                <Codeblock>
                                    {s.afk.logs
                                        .slice(0, 8)
                                        .map((l: any) => `[${l.time}] ${l.user} (${l.guild}/#${l.channel}): ${l.content}`)
                                        .join("\n")}
                                </Codeblock>
                                <ActionButton
                                    title="Clear AFK Logs"
                                    color={COLORS.danger}
                                    onPress={() => {
                                        s.afk.logs = [];
                                        forceUpdate();
                                        showToast("AFK logs cleared");
                                    }}
                                />
                            </>
                        )}
                    </SectionCard>
                </>
            )}

            {tab === "rpc" && (
                <>
                    <SectionCard title="Rich Presence Status" subtitle={rpcSummary} accent={COLORS.green}>
                        <ToggleRow
                            label="Enable RPC"
                            subLabel="Broadcasts Rich Presence via Discord LOCAL_ACTIVITY_UPDATE."
                            value={s.rpc.enabled}
                            accent={COLORS.green}
                            onValueChange={(v) => {
                                s.rpc.enabled = v;
                                if (v) startRpcLoop();
                                else {
                                    stopRpcLoop();
                                    clearRpc();
                                }
                                forceUpdate();
                            }}
                        />
                        <View style={{ marginTop: 10 }}>
                            <ChipRow
                                label="Activity Type"
                                options={ACTIVITY_TYPES}
                                selected={s.rpc.type}
                                onSelect={(val) => {
                                    s.rpc.type = val;
                                    forceUpdate();
                                    if (s.rpc.enabled) void applyRpc();
                                }}
                            />
                            <FieldInput
                                label="Name (Top Line)"
                                value={s.rpc.name}
                                placeholder="Chrolo"
                                onChange={(v) => {
                                    s.rpc.name = v;
                                }}
                            />
                            <FieldInput
                                label="Application ID (Optional)"
                                value={s.rpc.applicationId}
                                placeholder="Leave empty for your user ID or spoof ID"
                                onChange={(v) => {
                                    s.rpc.applicationId = v;
                                }}
                            />
                            <FieldInput
                                label="Details (Second Line)"
                                value={s.rpc.details}
                                placeholder="Preparing for battle"
                                onChange={(v) => {
                                    s.rpc.details = v;
                                }}
                            />
                            <FieldInput
                                label="State (Third Line)"
                                value={s.rpc.state}
                                placeholder="Level 99"
                                onChange={(v) => {
                                    s.rpc.state = v;
                                }}
                            />
                        </View>
                    </SectionCard>

                    <SectionCard
                        title="Platform & App Spoofing"
                        subtitle="Displays PlayStation 5 (PS5 tag) or Crunchyroll app badges on your RPC."
                        accent="#0070D1"
                    >
                        <ToggleRow
                            label="Enable App / Platform Spoofing"
                            subLabel="Overrides Application ID & sets platform tag when PlayStation is chosen."
                            value={s.rpc.spoofEnabled}
                            accent="#0070D1"
                            onValueChange={(v) => {
                                s.rpc.spoofEnabled = v;
                                if (v && s.rpc.spoofType === "none") {
                                    s.rpc.spoofType = "playstation";
                                    s.rpc.platform = "ps5";
                                }
                                forceUpdate();
                                if (s.rpc.enabled) void applyRpc();
                            }}
                        />

                        <View style={{ flexDirection: "row", gap: 8, marginTop: 10, marginBottom: 12 }}>
                            {(["playstation", "crunchyroll"] as const).map((key) => {
                                const app = SPOOF_APPS[key];
                                const active = s.rpc.spoofEnabled && s.rpc.spoofType === key;
                                return (
                                    <TouchableOpacity
                                        key={key}
                                        activeOpacity={0.8}
                                        onPress={() => {
                                            s.rpc.spoofEnabled = true;
                                            s.rpc.spoofType = key;
                                            if (key === "playstation") s.rpc.platform = "ps5";
                                            else if (s.rpc.platform === "ps5") s.rpc.platform = "";
                                            forceUpdate();
                                            if (s.rpc.enabled) void applyRpc();
                                            showToast(`Selected ${app.name}`);
                                        }}
                                        style={{
                                            flex: 1,
                                            alignItems: "center",
                                            paddingVertical: 12,
                                            paddingHorizontal: 8,
                                            borderRadius: 12,
                                            backgroundColor: active ? "rgba(0,112,209,0.22)" : COLORS.inputBg,
                                            borderWidth: 1.5,
                                            borderColor: active ? "#0070D1" : COLORS.inputBorder,
                                        }}
                                    >
                                        <Image
                                            source={{ uri: app.icon }}
                                            style={{ width: 34, height: 34, borderRadius: 8, marginBottom: 6 }}
                                        />
                                        <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: "700" }}>
                                            {app.name}
                                        </Text>
                                        <Text style={{ color: COLORS.muted, fontSize: 10, marginTop: 2 }}>
                                            {key === "playstation" ? "Adds PS5 Tag" : "App Override"}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <ChipRow
                            label="Platform Tag (activity.platform)"
                            options={PLATFORM_TAGS}
                            selected={s.rpc.platform || ""}
                            onSelect={(val) => {
                                s.rpc.platform = val;
                                forceUpdate();
                                if (s.rpc.enabled) void applyRpc();
                            }}
                        />
                    </SectionCard>

                    <SectionCard
                        title="Game Spoofing"
                        subtitle="Overrides custom fields above with a native game presence + PS5 tag."
                        accent="#FF6B81"
                    >
                        <ToggleRow
                            label="Enable Game Spoofing"
                            subLabel={
                                s.rpc.gameSpoofing && SPOOF_GAMES[s.rpc.selectedGame]
                                    ? `Active: ${SPOOF_GAMES[s.rpc.selectedGame].name}`
                                    : "Select a game preset below"
                            }
                            value={s.rpc.gameSpoofing}
                            accent="#FF6B81"
                            onValueChange={(v) => {
                                s.rpc.gameSpoofing = v;
                                if (v) s.rpc.epochGameTimestamp = Date.now();
                                forceUpdate();
                                if (s.rpc.enabled) void applyRpc();
                            }}
                        />
                        <View
                            style={{
                                flexDirection: "row",
                                flexWrap: "wrap",
                                gap: 8,
                                marginTop: 10,
                                opacity: s.rpc.gameSpoofing ? 1 : 0.65,
                            }}
                        >
                            {Object.entries(SPOOF_GAMES).map(([key, g]) => {
                                const active = s.rpc.selectedGame === key;
                                return (
                                    <TouchableOpacity
                                        key={key}
                                        activeOpacity={0.8}
                                        onPress={() => {
                                            s.rpc.gameSpoofing = true;
                                            s.rpc.selectedGame = key;
                                            s.rpc.epochGameTimestamp = Date.now();
                                            forceUpdate();
                                            if (s.rpc.enabled) void applyRpc();
                                            showToast(`Game Spoof: ${g.name}`);
                                        }}
                                        style={{
                                            width: "48%",
                                            flexDirection: "row",
                                            alignItems: "center",
                                            padding: 9,
                                            borderRadius: 10,
                                            backgroundColor: active ? "rgba(255,107,129,0.18)" : COLORS.inputBg,
                                            borderWidth: 1.5,
                                            borderColor: active ? "#FF6B81" : COLORS.inputBorder,
                                        }}
                                    >
                                        <Image
                                            source={{ uri: g.img }}
                                            style={{ width: 28, height: 28, borderRadius: 6, marginRight: 8 }}
                                        />
                                        <View style={{ flex: 1 }}>
                                            <Text
                                                numberOfLines={1}
                                                style={{ color: COLORS.text, fontSize: 12, fontWeight: "700" }}
                                            >
                                                {g.name}
                                            </Text>
                                            <Text style={{ color: COLORS.muted, fontSize: 10 }}>PS5</Text>
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </SectionCard>

                    <SectionCard title="Time & Progress Bar (Spotify Style)" accent="#1DB954">
                        <ToggleRow
                            label="Enable Progress Bar"
                            subLabel="Shows elapsed / total duration progress bar on your activity."
                            value={s.rpc.enableProgressBar}
                            accent="#1DB954"
                            onValueChange={(v) => {
                                s.rpc.enableProgressBar = v;
                                forceUpdate();
                            }}
                        />
                        <View style={{ marginTop: 10 }}>
                            <FieldInput
                                label="Start Elapsed Offset (0 = now)"
                                value={String(s.rpc.startOffsetVal || "")}
                                placeholder="e.g. 5"
                                keyboardType="numeric"
                                onChange={(v) => {
                                    s.rpc.startOffsetVal = parseInt(v, 10) || 0;
                                }}
                            />
                            <ChipRow
                                label="Start Unit"
                                options={[
                                    { value: "minute", label: "Minutes" },
                                    { value: "hour", label: "Hours" },
                                    { value: "day", label: "Days" },
                                ]}
                                selected={s.rpc.startOffsetUnit}
                                onSelect={(val) => {
                                    s.rpc.startOffsetUnit = val;
                                    forceUpdate();
                                }}
                            />
                            {s.rpc.enableProgressBar && (
                                <>
                                    <FieldInput
                                        label="Total Duration (End Time)"
                                        value={String(s.rpc.endDurationVal || "")}
                                        placeholder="e.g. 10"
                                        keyboardType="numeric"
                                        onChange={(v) => {
                                            s.rpc.endDurationVal = parseInt(v, 10) || 0;
                                        }}
                                    />
                                    <ChipRow
                                        label="Duration Unit"
                                        options={[
                                            { value: "minute", label: "Minutes" },
                                            { value: "hour", label: "Hours" },
                                            { value: "day", label: "Days" },
                                        ]}
                                        selected={s.rpc.endDurationUnit}
                                        onSelect={(val) => {
                                            s.rpc.endDurationUnit = val;
                                            forceUpdate();
                                        }}
                                    />
                                </>
                            )}
                        </View>
                    </SectionCard>

                    <SectionCard title="Images & Interactive Buttons">
                        <FieldInput
                            label="Large Image URL or Asset Key"
                            value={s.rpc.largeImage}
                            placeholder="https://..."
                            onChange={(v) => {
                                s.rpc.largeImage = v;
                            }}
                        />
                        <FieldInput
                            label="Large Image Tooltip"
                            value={s.rpc.largeText}
                            placeholder="Hover text for large image"
                            onChange={(v) => {
                                s.rpc.largeText = v;
                            }}
                        />
                        <FieldInput
                            label="Small Image URL or Asset Key"
                            value={s.rpc.smallImage}
                            placeholder="https://..."
                            onChange={(v) => {
                                s.rpc.smallImage = v;
                            }}
                        />
                        <FieldInput
                            label="Small Image Tooltip"
                            value={s.rpc.smallText}
                            placeholder="Hover text for small image"
                            onChange={(v) => {
                                s.rpc.smallText = v;
                            }}
                        />
                        <FieldInput
                            label="Button 1 Label"
                            value={s.rpc.button1Text}
                            placeholder="Visit Website"
                            onChange={(v) => {
                                s.rpc.button1Text = v;
                            }}
                        />
                        <FieldInput
                            label="Button 1 URL"
                            value={s.rpc.button1Url}
                            placeholder="https://..."
                            onChange={(v) => {
                                s.rpc.button1Url = v;
                            }}
                        />
                        <FieldInput
                            label="Button 2 Label"
                            value={s.rpc.button2Text}
                            placeholder="Join Server"
                            onChange={(v) => {
                                s.rpc.button2Text = v;
                            }}
                        />
                        <FieldInput
                            label="Button 2 URL"
                            value={s.rpc.button2Url}
                            placeholder="https://..."
                            onChange={(v) => {
                                s.rpc.button2Url = v;
                            }}
                        />

                        <ActionButton
                            title="Apply & Save RPC"
                            color={COLORS.green}
                            onPress={() => {
                                s.rpc.enabled = true;
                                startRpcLoop();
                                void applyRpc();
                                forceUpdate();
                                showToast("RPC applied");
                            }}
                        />
                        <ActionButton
                            title="Clear RPC"
                            color={COLORS.danger}
                            onPress={() => {
                                s.rpc.enabled = false;
                                stopRpcLoop();
                                clearRpc();
                                forceUpdate();
                                showToast("RPC cleared");
                            }}
                        />
                    </SectionCard>
                </>
            )}

            {tab === "ai" && (
                <>
                    <SectionCard
                        title="Fast Model (Primary)"
                        subtitle="Connect OpenAI, Gemini, Anthropic, Groq, OpenRouter, DeepSeek, Ollama, or any Base URL."
                        accent="#A855F7"
                    >
                        <ChipRow
                            label="Provider"
                            options={AI_PROVIDERS.map((p) => ({ value: p.id, label: p.label }))}
                            selected={s.ai.fastProvider}
                            onSelect={(val) => {
                                const meta = AI_PROVIDERS.find((p) => p.id === val);
                                s.ai.fastProvider = val;
                                if (meta) {
                                    s.ai.fastBaseUrl = meta.defaultBaseUrl;
                                    if (meta.defaultModel) {
                                        s.ai.fastModel = meta.defaultModel;
                                    }
                                }
                                forceUpdate();
                            }}
                        />
                        <FieldInput
                            label="Fast Model ID (or provider:model_id)"
                            value={s.ai.fastModel}
                            placeholder="e.g. gemini-2.5-flash, gpt-4o-mini, deepseek-v4-flash-free"
                            onChange={(v) => {
                                s.ai.fastModel = v;
                            }}
                        />
                        <FieldInput
                            label="Fast API Key"
                            value={s.ai.fastApiKey}
                            placeholder="sk-... / AIza... / gsk_... (blank if free/local)"
                            onChange={(v) => {
                                s.ai.fastApiKey = v;
                            }}
                        />
                        <FieldInput
                            label="Fast Base URL (Optional Override)"
                            value={s.ai.fastBaseUrl}
                            placeholder="e.g. https://api.openai.com/v1 or http://127.0.0.1:11434/v1"
                            onChange={(v) => {
                                s.ai.fastBaseUrl = v;
                            }}
                        />
                        <ModelDiscoveryPanel
                            tier="fast"
                            provider={s.ai.fastProvider}
                            baseUrl={s.ai.fastBaseUrl}
                            apiKey={s.ai.fastApiKey}
                            activeModel={s.ai.fastModel}
                            onSelectActive={(modelId) => {
                                s.ai.fastModel = modelId;
                                forceUpdate();
                            }}
                            onAddAllToPool={(modelIds) =>
                                appendModelsToPool("fast", modelIds, s.ai.fastProvider, s.ai.fastApiKey, s.ai.fastBaseUrl)
                            }
                        />
                        <ConnectedModelsPanel
                            tier="fast"
                            models={s.ai.fastModels}
                            onAddCurrent={() => {
                                if (!s.ai.fastModel?.trim()) {
                                    showToast("Enter a Fast Model ID first");
                                    return;
                                }
                                const added = appendModelsToPool(
                                    "fast",
                                    [s.ai.fastModel.trim()],
                                    s.ai.fastProvider,
                                    s.ai.fastApiKey,
                                    s.ai.fastBaseUrl
                                );
                                showToast(
                                    added > 0
                                        ? `Added ${s.ai.fastModel.trim()} to Fast pool`
                                        : "Model already in Fast pool"
                                );
                            }}
                            onClearAll={() => {
                                s.ai.fastModels = [];
                                forceUpdate();
                                showToast("Cleared Fast pool");
                            }}
                            onToggle={(id) => {
                                const target = s.ai.fastModels.find((m) => m.id === id);
                                if (target) target.enabled = !target.enabled;
                                forceUpdate();
                            }}
                            onRemove={(id) => {
                                s.ai.fastModels = s.ai.fastModels.filter((m) => m.id !== id);
                                forceUpdate();
                            }}
                            onTest={(entry) => {
                                setAiTestOut(`Testing ${entry.provider}:${entry.modelId}...`);
                                testModelEntry("fast", entry)
                                    .then((res) => {
                                        setAiTestOut(res);
                                        showToast("Model OK");
                                    })
                                    .catch((e) => {
                                        const msg = `Error: ${e?.message || e}`;
                                        setAiTestOut(msg);
                                        showToast(msg);
                                    });
                            }}
                        />
                        <ActionButton
                            title="Test Fast Model"
                            color="#A855F7"
                            onPress={() => {
                                setAiTestOut("Testing Fast model...");
                                testAiTier("fast")
                                    .then((res) => {
                                        setAiTestOut(res);
                                        showToast("Fast model OK");
                                    })
                                    .catch((e) => {
                                        const msg = `Fast error: ${e?.message || e}`;
                                        setAiTestOut(msg);
                                        showToast(msg);
                                    });
                            }}
                        />
                        {aiTestOut ? (
                            <View style={{ marginTop: 8 }}>
                                <Codeblock>{aiTestOut}</Codeblock>
                            </View>
                        ) : null}
                    </SectionCard>

                    <SectionCard
                        title="Deep Model & Smart Routing"
                        subtitle="Optional heavier model for complex prompts, code, !!prefix, or automatic error fallback."
                        accent="#EC4899"
                    >
                        <ToggleRow
                            label="Auto Route (Fast ↔ Deep)"
                            subLabel="Routes complex/code/!! messages to Deep model automatically when set."
                            value={s.ai.autoRoute}
                            accent="#EC4899"
                            onValueChange={(v) => {
                                s.ai.autoRoute = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Fallback on Error"
                            subLabel="Automatically retries with the alternate model if one provider fails."
                            value={s.ai.fallbackOnError}
                            accent="#EC4899"
                            onValueChange={(v) => {
                                s.ai.fallbackOnError = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Free OpenCode Fallback"
                            subLabel="If Fast & Deep hit 429/quota limits, fall back to free OpenCode model."
                            value={s.ai.fallbackToFree}
                            accent="#EC4899"
                            onValueChange={(v) => {
                                s.ai.fallbackToFree = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Show Model Badge in Replies"
                            subLabel="Appends subtle [fast/deep: provider:model] footer."
                            value={s.ai.showModelBadge}
                            onValueChange={(v) => {
                                s.ai.showModelBadge = v;
                                forceUpdate();
                            }}
                        />
                        <View style={{ marginTop: 10 }}>
                            <ChipRow
                                label="Multi-Model Strategy (when >1 Fast or Deep model connected)"
                                options={[
                                    { value: "fallback", label: "Fallback Chain" },
                                    { value: "round_robin", label: "Round-Robin" },
                                ]}
                                selected={s.ai.multiModelStrategy || "fallback"}
                                onSelect={(val) => {
                                    s.ai.multiModelStrategy = val;
                                    forceUpdate();
                                }}
                            />
                            <ChipRow
                                label="Deep Provider"
                                options={AI_PROVIDERS.map((p) => ({ value: p.id, label: p.label }))}
                                selected={s.ai.deepProvider}
                                onSelect={(val) => {
                                    const meta = AI_PROVIDERS.find((p) => p.id === val);
                                    s.ai.deepProvider = val;
                                    if (meta) {
                                        s.ai.deepBaseUrl = meta.defaultBaseUrl;
                                        if (meta.defaultModel && (!s.ai.deepModel || AI_PROVIDERS.some((p) => p.defaultModel === s.ai.deepModel))) {
                                            s.ai.deepModel = meta.defaultModel;
                                        }
                                    }
                                    forceUpdate();
                                }}
                            />
                            <FieldInput
                                label="Deep Model ID (leave blank to disable)"
                                value={s.ai.deepModel}
                                placeholder="e.g. gpt-4o, claude-sonnet-4-20250514, gemini-2.5-pro"
                                onChange={(v) => {
                                    s.ai.deepModel = v;
                                }}
                            />
                            <FieldInput
                                label="Deep API Key (falls back to Fast API Key if blank)"
                                value={s.ai.deepApiKey}
                                placeholder="Optional separate API key"
                                onChange={(v) => {
                                    s.ai.deepApiKey = v;
                                }}
                            />
                            <FieldInput
                                label="Deep Base URL (Optional Override)"
                                value={s.ai.deepBaseUrl}
                                placeholder="Custom Deep endpoint URL"
                                onChange={(v) => {
                                    s.ai.deepBaseUrl = v;
                                }}
                            />
                            <ModelDiscoveryPanel
                                tier="deep"
                                provider={s.ai.deepProvider}
                                baseUrl={s.ai.deepBaseUrl}
                                apiKey={s.ai.deepApiKey || s.ai.fastApiKey}
                                activeModel={s.ai.deepModel}
                                onSelectActive={(modelId) => {
                                    s.ai.deepModel = modelId;
                                    forceUpdate();
                                }}
                                onAddAllToPool={(modelIds) =>
                                    appendModelsToPool("deep", modelIds, s.ai.deepProvider, s.ai.deepApiKey, s.ai.deepBaseUrl)
                                }
                            />
                            <ConnectedModelsPanel
                                tier="deep"
                                models={s.ai.deepModels}
                                onAddCurrent={() => {
                                    if (!s.ai.deepModel?.trim()) {
                                        showToast("Enter a Deep Model ID first");
                                        return;
                                    }
                                    const added = appendModelsToPool(
                                        "deep",
                                        [s.ai.deepModel.trim()],
                                        s.ai.deepProvider,
                                        s.ai.deepApiKey,
                                        s.ai.deepBaseUrl
                                    );
                                    showToast(
                                        added > 0
                                            ? `Added ${s.ai.deepModel.trim()} to Deep pool`
                                            : "Model already in Deep pool"
                                    );
                                }}
                                onClearAll={() => {
                                    s.ai.deepModels = [];
                                    forceUpdate();
                                    showToast("Cleared Deep pool");
                                }}
                                onToggle={(id) => {
                                    const target = s.ai.deepModels.find((m) => m.id === id);
                                    if (target) target.enabled = !target.enabled;
                                    forceUpdate();
                                }}
                                onRemove={(id) => {
                                    s.ai.deepModels = s.ai.deepModels.filter((m) => m.id !== id);
                                    forceUpdate();
                                }}
                                onTest={(entry) => {
                                    setAiTestOut(`Testing ${entry.provider}:${entry.modelId}...`);
                                    testModelEntry("deep", entry)
                                        .then((res) => {
                                            setAiTestOut(res);
                                            showToast("Model OK");
                                        })
                                        .catch((e) => {
                                            const msg = `Error: ${e?.message || e}`;
                                            setAiTestOut(msg);
                                            showToast(msg);
                                        });
                                }}
                            />
                            <ActionButton
                                title="Disable Deep Model"
                                color="#4E5058"
                                onPress={() => {
                                    s.ai.deepModel = "";
                                    s.ai.deepBaseUrl = "";
                                    forceUpdate();
                                    showToast("Deep model cleared");
                                }}
                            />
                            <ActionButton
                                title="Test Deep Model"
                                color="#EC4899"
                                onPress={() => {
                                    setAiTestOut("Testing Deep model...");
                                    testAiTier("deep")
                                        .then((res) => {
                                            setAiTestOut(res);
                                            showToast("Deep model OK");
                                        })
                                        .catch((e) => {
                                            const msg = `Deep error: ${e?.message || e}`;
                                            setAiTestOut(msg);
                                            showToast(msg);
                                        });
                                }}
                            />
                        </View>
                    </SectionCard>

                    <SectionCard
                        title="AI Tools & Context"
                        subtitle="Web search, URL reading, vision, reply quotes, and message batching."
                        accent="#06B6D4"
                    >
                        <ToggleRow
                            label="Contextual System Prompt"
                            subLabel="Includes current time, sender name, and server/channel context."
                            value={s.ai.enableContextualPrompt}
                            accent="#06B6D4"
                            onValueChange={(v) => {
                                s.ai.enableContextualPrompt = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Reply Quote Context"
                            subLabel="Feeds the quoted message into the AI when someone replies."
                            value={s.ai.enableReplyContext}
                            accent="#06B6D4"
                            onValueChange={(v) => {
                                s.ai.enableReplyContext = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Image Understanding (Vision)"
                            subLabel="Passes attached images straight to supported models."
                            value={s.ai.enableVision}
                            accent="#06B6D4"
                            onValueChange={(v) => {
                                s.ai.enableVision = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Website URL Reader"
                            subLabel="Fetches and reads web links shared in messages."
                            value={s.ai.enableWebsiteTools}
                            accent="#06B6D4"
                            onValueChange={(v) => {
                                s.ai.enableWebsiteTools = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="DuckDuckGo Web Search (Free)"
                            subLabel="Searches DuckDuckGo for current/live questions (no key needed)."
                            value={s.ai.enableDuckDuckGo}
                            accent="#06B6D4"
                            onValueChange={(v) => {
                                s.ai.enableDuckDuckGo = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Brave Search API"
                            subLabel="Uses Brave Search instead of DuckDuckGo when API key is set."
                            value={s.ai.enableBraveSearch}
                            accent="#06B6D4"
                            onValueChange={(v) => {
                                s.ai.enableBraveSearch = v;
                                forceUpdate();
                            }}
                        />
                        {s.ai.enableBraveSearch && (
                            <View style={{ marginTop: 8 }}>
                                <FieldInput
                                    label="Brave Search API Key"
                                    value={s.ai.braveApiKey}
                                    placeholder="BSA..."
                                    onChange={(v) => {
                                        s.ai.braveApiKey = v;
                                    }}
                                />
                            </View>
                        )}
                        <ToggleRow
                            label="Gemini Google Search Grounding"
                            subLabel="Uses extra Gemini quota (may trigger 429 on free keys; DuckDuckGo search is already built-in)."
                            value={s.ai.geminiSearch}
                            accent="#06B6D4"
                            onValueChange={(v) => {
                                s.ai.geminiSearch = v;
                                forceUpdate();
                            }}
                        />
                        <ToggleRow
                            label="Message Batching (Debounce)"
                            subLabel="Combines rapid consecutive messages from the same user before replying."
                            value={s.ai.enableBatching}
                            accent="#06B6D4"
                            onValueChange={(v) => {
                                s.ai.enableBatching = v;
                                forceUpdate();
                            }}
                        />
                        {s.ai.enableBatching && (
                            <View style={{ marginTop: 8 }}>
                                <FieldInput
                                    label="Batch Window (seconds)"
                                    value={String(s.ai.batchWindowSec || 4)}
                                    keyboardType="numeric"
                                    onChange={(v) => {
                                        s.ai.batchWindowSec = parseInt(v, 10) || 4;
                                    }}
                                />
                            </View>
                        )}
                    </SectionCard>

                    <SectionCard
                        title="Where AI Replies, Targeting & Image Gen"
                        subtitle="Configure DM/Server reply modes, detect servers (#general), target channels, and send AI messages or SD3 images."
                        accent="#A855F7"
                    >
                        <ChipRow
                            label="Direct Messages (DMs)"
                            options={[
                                { value: "off", label: "Off" },
                                { value: "all", label: "All DMs" },
                                { value: "selected", label: "DM User IDs Only" },
                            ]}
                            selected={s.ai.dmMode}
                            onSelect={(val) => {
                                s.ai.dmMode = val;
                                s.ai.global = false;
                                forceUpdate();
                            }}
                        />
                        <ChipRow
                            label="Group DMs"
                            options={[
                                { value: "off", label: "Off" },
                                { value: "mention", label: "When Mentioned" },
                                { value: "all", label: "All Messages" },
                            ]}
                            selected={s.ai.groupDmMode}
                            onSelect={(val) => {
                                s.ai.groupDmMode = val;
                                s.ai.global = false;
                                forceUpdate();
                            }}
                        />
                        <ChipRow
                            label="Servers"
                            options={[
                                { value: "off", label: "Off" },
                                { value: "mention", label: "When Mentioned" },
                                { value: "selected", label: "Selected IDs (Mention)" },
                                { value: "all", label: "All Messages" },
                            ]}
                            selected={s.ai.serverMode}
                            onSelect={(val) => {
                                s.ai.serverMode = val;
                                s.ai.global = false;
                                forceUpdate();
                            }}
                        />
                        {s.ai.global && (
                            <ActionButton
                                title="Disable Legacy Global Mode (Stop Replying Everywhere)"
                                color={COLORS.danger}
                                onPress={() => {
                                    s.ai.global = false;
                                    forceUpdate();
                                    showToast("Legacy Global AI disabled");
                                }}
                            />
                        )}

                        <ServerTargetAndImagePanel
                            onAddChannelAlways={(channelId, label) => {
                                if (!s.ai.freeWillChannels.includes(channelId)) {
                                    s.ai.freeWillChannels = [...s.ai.freeWillChannels, channelId];
                                    forceUpdate();
                                    showToast(`Added ${label} to Always Reply`);
                                } else {
                                    showToast(`${label} already in Always Reply`);
                                }
                            }}
                            onAddChannelMention={(channelId, label) => {
                                if (!s.ai.enabledChannels.includes(channelId)) {
                                    s.ai.enabledChannels = [...s.ai.enabledChannels, channelId];
                                }
                                s.ai.serverMode = "selected";
                                s.ai.global = false;
                                forceUpdate();
                                showToast(`Added ${label} to Mention Reply`);
                            }}
                            onAddServerMention={(guildId, label) => {
                                if (!s.ai.enabledServers.includes(guildId)) {
                                    s.ai.enabledServers = [...s.ai.enabledServers, guildId];
                                }
                                s.ai.serverMode = "selected";
                                s.ai.global = false;
                                forceUpdate();
                                showToast(`Added ${label} to Mention Servers`);
                            }}
                        />

                        <FieldInput
                            label="Nvidia SD3 API Key (/chrolo-img & Generate Image)"
                            value={s.ai.nvidiaApiKey}
                            placeholder="nvapi-..."
                            onChange={(v) => {
                                s.ai.nvidiaApiKey = v;
                            }}
                        />
                        <FieldInput
                            label="Free-Will Channels (Always Reply)"
                            value={s.ai.freeWillChannels.join(", ")}
                            placeholder="Channel IDs..."
                            onChange={(v) => {
                                s.ai.freeWillChannels = parseCsvList(v);
                            }}
                        />
                        <FieldInput
                            label="Enabled Channels (Mention)"
                            value={s.ai.enabledChannels.join(", ")}
                            placeholder="Channel IDs..."
                            onChange={(v) => {
                                s.ai.enabledChannels = parseCsvList(v);
                            }}
                        />
                        <FieldInput
                            label="Enabled Servers (Mention)"
                            value={s.ai.enabledServers.join(", ")}
                            placeholder="Guild IDs..."
                            onChange={(v) => {
                                s.ai.enabledServers = parseCsvList(v);
                            }}
                        />
                        <FieldInput
                            label="DM User IDs"
                            value={s.ai.dmUsers.join(", ")}
                            placeholder="User IDs..."
                            onChange={(v) => {
                                s.ai.dmUsers = parseCsvList(v);
                            }}
                        />
                        <FieldInput
                            label="Blocked User IDs"
                            value={s.ai.blockedUsers.join(", ")}
                            placeholder="User IDs..."
                            onChange={(v) => {
                                s.ai.blockedUsers = parseCsvList(v);
                            }}
                        />
                        <ActionButton
                            title="Clear AI Chat History"
                            color={COLORS.danger}
                            onPress={() => {
                                s.ai.history = {};
                                showToast("AI conversation history cleared");
                            }}
                        />
                    </SectionCard>

                    <SectionCard title="AI Persona & Behavior" accent="#A855F7">
                        <ToggleRow
                            label="Disable Reply Ping"
                            subLabel="Send AI responses without replying/pinging the user."
                            value={s.ai.disablePing}
                            onValueChange={(v) => {
                                s.ai.disablePing = v;
                                forceUpdate();
                            }}
                        />
                        <View style={{ marginTop: 10 }}>
                            <FieldInput
                                label="AI Name"
                                value={s.ai.aiName}
                                onChange={(v) => {
                                    s.ai.aiName = v;
                                }}
                            />
                            <FieldInput
                                label="Personality"
                                value={s.ai.personality}
                                multiline
                                onChange={(v) => {
                                    s.ai.personality = v;
                                }}
                            />
                            <FieldInput
                                label="Backstory"
                                value={s.ai.backstory}
                                multiline
                                onChange={(v) => {
                                    s.ai.backstory = v;
                                }}
                            />
                            <FieldInput
                                label="Rules"
                                value={s.ai.rules}
                                multiline
                                onChange={(v) => {
                                    s.ai.rules = v;
                                }}
                            />
                            <FieldInput
                                label="Max History Messages Per User"
                                value={String(s.ai.maxHistory || 10)}
                                keyboardType="numeric"
                                onChange={(v) => {
                                    s.ai.maxHistory = parseInt(v, 10) || 10;
                                }}
                            />
                        </View>
                    </SectionCard>
                </>
            )}

            {tab === "tools" && (
                <>
                    <SectionCard
                        title="Discord Quest Auto-Completer"
                        subtitle={`Status: ${questRunner.running ? "Running..." : "Idle"} • Supports Video, Mobile Video, Desktop/Xbox/PS Play, Activity & Achievements`}
                        accent={COLORS.green}
                    >
                        <ActionButton
                            title={questRunner.running ? "Quest Runner Active..." : "Start Active Quests"}
                            color={COLORS.green}
                            onPress={() => {
                                if (!questRunner.running) void questRunner.runAllValid();
                            }}
                        />
                        <ActionButton
                            title="Claim Completed Rewards"
                            color={COLORS.accent}
                            onPress={() => {
                                questRunner.claimAllRewards().then((msg) => showToast(msg));
                            }}
                        />
                        <ActionButton
                            title="Stop Quest Runner"
                            color={COLORS.danger}
                            onPress={() => questRunner.stopAll()}
                        />
                        {questRunner.logs.length > 0 && (
                            <View style={{ marginTop: 10 }}>
                                <Codeblock>{questRunner.logs.slice(0, 12).join("\n")}</Codeblock>
                            </View>
                        )}
                    </SectionCard>

                    <SectionCard title="Server Cloner" accent="#F97316">
                        <FieldInput
                            label="Source Guild ID"
                            value={cloneSrc}
                            placeholder="Guild ID to copy from"
                            onChange={setCloneSrc}
                        />
                        <FieldInput
                            label="Target Guild ID"
                            value={cloneDst}
                            placeholder="Guild ID to overwrite"
                            onChange={setCloneDst}
                        />
                        <ToggleRow
                            label="Delete Existing Target Channels"
                            value={cloneDelCh}
                            onValueChange={setCloneDelCh}
                        />
                        <ToggleRow
                            label="Delete Existing Target Roles"
                            value={cloneDelRoles}
                            onValueChange={setCloneDelRoles}
                        />
                        <ToggleRow label="Clone Emojis" value={cloneEmojis} onValueChange={setCloneEmojis} />
                        <ToggleRow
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
                            color={COLORS.danger}
                            onPress={() => serverCloner.stop()}
                        />
                        {serverCloner.logs.length > 0 && (
                            <View style={{ marginTop: 10 }}>
                                <Codeblock>{serverCloner.logs.slice(0, 15).join("\n")}</Codeblock>
                            </View>
                        )}
                    </SectionCard>
                </>
            )}

            {tab === "auto" && (
                <>
                    <SectionCard title="Clipboard Snippets (/chrolo-clip)">
                        <FieldInput
                            label="Trigger Key"
                            value={clipKey}
                            placeholder="e.g. rules"
                            onChange={setClipKey}
                        />
                        <FieldInput
                            label="Response Text"
                            value={clipVal}
                            placeholder="Text to send..."
                            multiline
                            onChange={setClipVal}
                        />
                        <ActionButton
                            title="Save Clipboard Snippet"
                            onPress={() => {
                                if (!clipKey.trim() || !clipVal.trim()) return;
                                s.clipboard.triggers[clipKey.trim()] = clipVal;
                                setClipKey("");
                                setClipVal("");
                                forceUpdate();
                                showToast("Snippet saved");
                            }}
                        />
                        {Object.entries(s.clipboard.triggers).map(([k, v]: [string, any]) => (
                            <ListItemRow
                                key={k}
                                title={k}
                                subtitle={`${String(v).slice(0, 60)} (tap to delete)`}
                                onPress={() => {
                                    delete s.clipboard.triggers[k];
                                    forceUpdate();
                                    showToast(`Deleted ${k}`);
                                }}
                            />
                        ))}
                    </SectionCard>

                    <SectionCard title="Auto-Reactions" accent={COLORS.amber}>
                        <ToggleRow
                            label="Global Auto-Reactions"
                            value={s.reactions.global}
                            accent={COLORS.amber}
                            onValueChange={(v) => {
                                s.reactions.global = v;
                                forceUpdate();
                            }}
                        />
                        <View style={{ marginTop: 10 }}>
                            <FieldInput
                                label="Text Trigger (or User ID)"
                                value={reactTrigger}
                                placeholder="keyword or user ID"
                                onChange={setReactTrigger}
                            />
                            <FieldInput
                                label="Emoji (unicode or <:name:id>)"
                                value={reactEmoji}
                                placeholder="🔥"
                                onChange={setReactEmoji}
                            />
                        </View>
                        <ActionButton
                            title="Add Text Reaction Trigger"
                            onPress={() => {
                                if (!reactTrigger.trim() || !reactEmoji.trim()) return;
                                const list = s.reactions.textTriggers[reactTrigger.trim()] || [];
                                list.push(reactEmoji.trim());
                                s.reactions.textTriggers[reactTrigger.trim()] = list;
                                setReactTrigger("");
                                setReactEmoji("");
                                forceUpdate();
                                showToast("Added text trigger");
                            }}
                        />
                        <ActionButton
                            title="Add User ID Reaction Trigger"
                            color="#3B82F6"
                            onPress={() => {
                                if (!reactTrigger.trim() || !reactEmoji.trim()) return;
                                const list = s.reactions.userTriggers[reactTrigger.trim()] || [];
                                list.push(reactEmoji.trim());
                                s.reactions.userTriggers[reactTrigger.trim()] = list;
                                setReactTrigger("");
                                setReactEmoji("");
                                forceUpdate();
                                showToast("Added user trigger");
                            }}
                        />
                        {Object.entries(s.reactions.textTriggers).map(([k, list]: [string, any]) => (
                            <ListItemRow
                                key={`txt-${k}`}
                                title={`Text: "${k}"`}
                                subtitle={`${(list || []).join(" ")} (tap to remove)`}
                                onPress={() => {
                                    delete s.reactions.textTriggers[k];
                                    forceUpdate();
                                }}
                            />
                        ))}
                        {Object.entries(s.reactions.userTriggers).map(([k, list]: [string, any]) => (
                            <ListItemRow
                                key={`usr-${k}`}
                                title={`User: ${k}`}
                                subtitle={`${(list || []).join(" ")} (tap to remove)`}
                                onPress={() => {
                                    delete s.reactions.userTriggers[k];
                                    forceUpdate();
                                }}
                            />
                        ))}
                    </SectionCard>

                    <SectionCard title="Auto-Message Timers">
                        <FieldInput label="Channel ID" value={autoCh} onChange={setAutoCh} />
                        <FieldInput label="Message" value={autoMsgText} multiline onChange={setAutoMsgText} />
                        <FieldInput
                            label="Interval (minutes)"
                            value={autoInterval}
                            keyboardType="numeric"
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
                                forceUpdate();
                                showToast("Auto-message scheduled");
                            }}
                        />
                        {s.autoMsg.map((item: any) => (
                            <ListItemRow
                                key={item.id}
                                title={`#${item.channelId} every ${item.interval} ${item.unit}(s)`}
                                subtitle={`${item.message.slice(0, 50)} (tap to remove)`}
                                onPress={() => {
                                    s.autoMsg = s.autoMsg.filter((x: any) => x.id !== item.id);
                                    syncSchedulers();
                                    forceUpdate();
                                }}
                            />
                        ))}
                    </SectionCard>

                    <SectionCard title="Channel Mirror">
                        <FieldInput label="Source Channel ID" value={mirrorSrc} onChange={setMirrorSrc} />
                        <FieldInput
                            label="Target Channel ID (if no webhook)"
                            value={mirrorDst}
                            onChange={setMirrorDst}
                        />
                        <FieldInput label="Webhook URL (optional)" value={mirrorWebhook} onChange={setMirrorWebhook} />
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
                                forceUpdate();
                                showToast("Mirror added");
                            }}
                        />
                        {Object.entries(s.mirrors).map(([src, r]: [string, any]) => (
                            <ListItemRow
                                key={src}
                                title={`${src} -> ${r.mode === "webhook" ? "Webhook" : r.targetId}`}
                                subtitle="Tap to delete mirror"
                                onPress={() => {
                                    delete s.mirrors[src];
                                    forceUpdate();
                                }}
                            />
                        ))}
                    </SectionCard>

                    <SectionCard title="Text Welcomer">
                        <FieldInput label="Guild ID" value={welcomeGuild} onChange={setWelcomeGuild} />
                        <FieldInput label="Welcome Channel ID" value={welcomeCh} onChange={setWelcomeCh} />
                        <FieldInput
                            label="Message ({user}, {server}, {count})"
                            value={welcomeText}
                            multiline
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
                                forceUpdate();
                                showToast("Welcomer saved");
                            }}
                        />
                        {Object.entries(s.welcomer).map(([gid, w]: [string, any]) => (
                            <ListItemRow
                                key={gid}
                                title={`Guild ${gid} -> #${w.channelId}`}
                                subtitle={`${w.textMessage} (tap to remove)`}
                                onPress={() => {
                                    delete s.welcomer[gid];
                                    forceUpdate();
                                }}
                            />
                        ))}
                    </SectionCard>
                </>
            )}
        </ScrollView>
    );
}
