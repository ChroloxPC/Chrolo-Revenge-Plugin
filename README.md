<div align="center">

# ⚡ Chrolo

**All-in-One Revenge / Vendetta Plugin Suite for Discord Android**

*Multi-Provider AI Engine • PlayStation 5 & Game Spoofing RPC Studio • Quest Auto-Completer • Server Cloner • Automation Suite*

<p>
  <a href="https://github.com/ChroloxPC/Chrolo-Revenge-Plugin/actions/workflows/pages.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/ChroloxPC/Chrolo-Revenge-Plugin/pages.yml?style=for-the-badge&label=Deploy&logo=githubactions&logoColor=white" alt="Deploy Status" />
  </a>
  <a href="https://github.com/ChroloxPC/Chrolo-Revenge-Plugin/releases">
    <img src="https://img.shields.io/github/v/release/ChroloxPC/Chrolo-Revenge-Plugin?style=for-the-badge&color=5865F2&logo=github" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Target-Revenge%20%2F%20Vendetta-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Revenge Compatible" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/License-ISC-23A55A?style=for-the-badge" alt="ISC License" />
</p>

</div>

---

## 📦 Install in Revenge

1. Open **Discord (Revenge)** → **Settings** → **Plugins** → **`+`**
2. Paste the plugin URL below (make sure there are no extra spaces):

```text
https://chroloxpc.github.io/Chrolo-Revenge-Plugin/chrolo/
```

3. Enable **Chrolo** and tap its **Settings** icon to configure AI providers, RPC spoofing, quests, server cloner, and automations.

<details>
<summary>Alternative Raw GitHub Install URL</summary>

```text
https://raw.githubusercontent.com/ChroloxPC/Chrolo-Revenge-Plugin/main/dist/chrolo/
```

</details>

---

## ✨ Feature Overview

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧠 AI Studio (Multi-Provider)</h3>
      <ul>
        <li><strong>12 AI Providers</strong>: OpenCode, OpenAI, Google Gemini, Anthropic, Groq, OpenRouter, DeepSeek, xAI, Mistral, Nvidia NIM, Ollama, or any Custom Base URL</li>
        <li><strong>Multi-Model Pools &amp; Discovery</strong>: Connect multiple <em>Fast</em> and <em>Deep</em> models with one-tap <strong>Fetch / Discover Models</strong> from any API Key &amp; Base URL, plus Fallback Chain or Round-Robin balancing</li>
        <li><strong>Agent Tools</strong>: Free DuckDuckGo search, Brave Search API, Gemini Google Search grounding, and Website URL reader</li>
        <li><strong>Rich Context</strong>: Image attachment vision, reply-quote context, contextual system prompts, message batching, and per-user history</li>
        <li><strong>Image Gen</strong>: Nvidia Stable Diffusion 3 Medium via <code>/chrolo-img</code></li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🎮 RPC Studio &amp; Spoofing</h3>
      <ul>
        <li><strong>PlayStation 5 &amp; Crunchyroll Spoofing</strong>: Injects PlayStation 5 (<code>platform: ps5</code>) and Crunchyroll application overrides</li>
        <li><strong>Platform Tag Selector</strong>: Override <code>PS5</code>, <code>PS4</code>, <code>Xbox</code>, <code>Desktop</code>, or <code>Embedded</code></li>
        <li><strong>9 Game Spoof Presets</strong>: Minecraft, Genshin Impact, Wuthering Waves, Forza Horizon 5, Arknights:Endfield, Valorant, GTA5, VRChat, Counter-Strike 2</li>
        <li><strong>Spotify-Style Progress Bar</strong>: Elapsed start offset + total duration progress bar</li>
        <li><strong>Full Customization</strong>: Activity type, large/small images with tooltips, and 2 clickable buttons</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🏆 Quests &amp; Server Cloner</h3>
      <ul>
        <li><strong>Quest Auto-Completer</strong>: Auto-enrolls and completes <code>WATCH_VIDEO</code>, <code>WATCH_VIDEO_ON_MOBILE</code>, <code>PLAY_ON_DESKTOP</code>, <code>PLAY_ON_XBOX</code>, <code>PLAY_ON_PLAYSTATION</code>, <code>PLAY_ACTIVITY</code>, and <code>ACHIEVEMENT_IN_ACTIVITY</code> quests with reward claiming &amp; live logs</li>
        <li><strong>Server Cloner</strong>: Clones roles, categories, channels, permission overwrites, emojis, and server name/icon with rate-limit pacing and live progress logs</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>⚙️ Automation &amp; Utilities</h3>
      <ul>
        <li><strong>AFK Mode</strong>: Auto-replies to mentions &amp; DMs (5-min cooldown) + up to 50 saved mention/DM logs</li>
        <li><strong>Auto-Reactions &amp; Mimic</strong>: Keyword/user reaction triggers and 10-minute user mimicry</li>
        <li><strong>Mirror &amp; Schedulers</strong>: Channel/webhook message mirroring, repeating auto-messages, clipboard snippets, and text welcomer</li>
        <li><strong>Chat Utilities</strong>: Safe math parser, fiat/crypto currency converter, IP lookup, and Instagram/YouTube embed fixers</li>
      </ul>
    </td>
  </tr>
</table>

---

## 💬 Slash Commands

| Command | Description | Key Options |
| :--- | :--- | :--- |
| `/chrolo` | Show live plugin status and command overview | — |
| `/chrolo-ai` | Ask Chrolo AI or toggle channel auto-reply | `prompt`, `deep`, `web`, `toggle_channel`, `reset_history`, `send` |
| `/chrolo-img` | Generate an image using Nvidia SD3 Medium | `prompt` |
| `/chrolo-rpc` | Control Rich Presence, PS5/Crunchyroll spoof, or games | `enabled`, `spoof`, `game`, `type`, `name`, `details`, `state` |
| `/chrolo-quests` | Auto-complete, list, or claim Discord quests | `action` (`start` / `stop` / `list` / `claim`) |
| `/chrolo-clone` | Clone a server's structure to a target server | `source_guild_id`, `target_guild_id` |
| `/chrolo-afk` | Toggle AFK auto-reply and custom reason | `enabled`, `reason` |
| `/chrolo-calc` | Evaluate math expressions safely | `expression`, `send` |
| `/chrolo-currency` | Convert fiat or crypto currencies | `amount`, `from`, `to`, `send` |
| `/chrolo-ip` | Geolocate an IP address or domain | `target`, `send` |
| `/chrolo-purge` | Delete your own recent messages (1–50) | `count` |
| `/chrolo-mimic` | Mimic a user's messages for 10 minutes | `user`, `off` |
| `/chrolo-waifu` | Fetch anime/reaction images (SFW / channel-aware NSFW) | `action`, `send` |
| `/chrolo-dm` | Send a direct message to a user ID | `user_id`, `message` |
| `/chrolo-say` | Send plain text to the current channel | `text` |
| `/chrolo-clip` | Send or list saved clipboard snippets | `trigger` |

---

## 🤖 Supported AI Providers

You can pick a provider directly in **Settings → AI Studio**, override any **Base URL**, or type `provider:model_id` (e.g. `google:gemini-2.5-flash`, `openai:gpt-4o`, `anthropic:claude-sonnet-4-20250514`, `groq:llama-3.3-70b-versatile`):

| Provider | Protocol | Default Base URL | Default Model |
| :--- | :--- | :--- | :--- |
| **OpenCode (Free)** | OpenAI-compatible | `https://opencode.ai/zen/v1` | `deepseek-v4-flash-free` |
| **OpenAI** | OpenAI-compatible | `https://api.openai.com/v1` | `gpt-4o-mini` |
| **Google Gemini** | Native Gemini REST | `https://generativelanguage.googleapis.com/v1beta` | `gemini-2.5-flash` |
| **Anthropic** | Native Messages API | `https://api.anthropic.com/v1` | `claude-sonnet-4-20250514` |
| **Groq** | OpenAI-compatible | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` |
| **OpenRouter** | OpenAI-compatible | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` |
| **DeepSeek** | OpenAI-compatible | `https://api.deepseek.com/v1` | `deepseek-chat` |
| **xAI Grok** | OpenAI-compatible | `https://api.x.ai/v1` | `grok-3-mini` |
| **Mistral** | OpenAI-compatible | `https://api.mistral.ai/v1` | `mistral-small-latest` |
| **Nvidia NIM** | OpenAI-compatible | `https://integrate.api.nvidia.com/v1` | `meta/llama-3.3-70b-instruct` |
| **Ollama / Local** | OpenAI-compatible | `http://127.0.0.1:11434/v1` | `llama3.2` |
| **Custom URL** | OpenAI-compatible | *(user defined)* | *(user defined)* |

---

## 🗂️ Project Structure

```text
chrolo-revenge/
├── .github/workflows/pages.yml      # Automated typecheck, build & GitHub Pages deploy
├── build.mjs                        # Pure-JS Rollup + TypeScript bundler & SHA-256 manifest generator
├── package.json
├── tsconfig.json
├── dist/chrolo/                     # Built Revenge bundle (index.js + manifest.json)
└── plugins/chrolo/
    ├── manifest.json
    └── src/
        ├── index.ts                 # Lifecycle hooks (onLoad / onUnload) & Flux subscriptions
        ├── vendetta.d.ts            # Ambient types for @vendetta/* & JSX
        ├── lib/
        │   ├── discord.ts           # Metro store wrappers, RestAPI & message helpers
        │   └── storage.ts           # MMKV-backed persistent config schema
        ├── modules/
        │   ├── ai.ts                # Dual-model AI engine, tools & vision
        │   ├── automation.ts        # AFK, reactions, mimic, mirror, schedulers, welcomer
        │   ├── cloner.ts            # Server structure & emoji cloner
        │   ├── quests.ts            # Discord Quest auto-completer
        │   ├── rpc.ts               # RPC Studio, PlayStation/Crunchyroll & game spoofing
        │   └── utilities.ts         # Safe math parser, currency, IP lookup, embed fixers
        ├── commands/index.ts        # 16 native slash commands + optional prefix handlers
        └── ui/Settings.tsx          # Custom React Native UI with animated switches & cards
```

---

## 🛠️ Building from Source

```bash
git clone https://github.com/ChroloxPC/Chrolo-Revenge-Plugin.git
cd Chrolo-Revenge-Plugin
pnpm install
pnpm typecheck
pnpm build
```

The compiled output is generated in `dist/chrolo/index.js` and `dist/chrolo/manifest.json` with an updated SHA-256 `hash`.

<details>
<summary>Platform Scope & Mobile Constraints</summary>

Because Revenge runs inside Discord Android's React Native / Hermes JS runtime (without Node native binaries or `ffmpeg`), headless voice-bot audio streaming/recording (`@discordjs/voice`, `ffmpeg-static`, Lavalink) and native `node-canvas` image card generation are intentionally omitted. The welcomer uses text mode (`{user}`, `{server}`, `{count}`).

</details>
