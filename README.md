# Chrolo for Revenge (Discord Android)

A **Revenge / Vendetta-compatible** Discord mobile plugin (**Chrolo**).

## Architecture

- **Runtime**: Runs inside Discord Android's React Native / Hermes JS environment via Revenge's `VdPluginManager` (`@vendetta/*` APIs).
- **Persistence**: Uses Revenge MMKV-backed `@vendetta/plugin` `storage`.
- **UI**: Native React Native settings panel (`@vendetta/ui/components` + `@vendetta/storage` `useProxy`).
- **Events & API**: Uses `FluxDispatcher` (`MESSAGE_CREATE`, `GUILD_MEMBER_ADD`, `LOCAL_ACTIVITY_UPDATE`) and Discord's internal `RestAPI` / Metro stores.

### Included Features
- **Slash Commands**: `/chrolo`, `/chrolo-calc`, `/chrolo-currency`, `/chrolo-ip`, `/chrolo-afk`, `/chrolo-ai`, `/chrolo-img`, `/chrolo-rpc`, `/chrolo-quests`, `/chrolo-clone`, `/chrolo-purge`, `/chrolo-mimic`, `/chrolo-waifu`, `/chrolo-dm`, `/chrolo-say`, `/chrolo-clip`
- **Chat Utilities**: Safe math parser, currency converter, IP lookup (`ipwho.is`), Instagram (`kkinstagram.com`) & YouTube (`koutube.com`) embed fixers, optional legacy prefix triggers
- **AI Chat & Image Gen**: OpenAI-compatible chat completions with per-user history + Nvidia SD3 Medium image generation
- **RPC & Game Spoofing**: Custom Rich Presence & 9 game spoof presets via `LOCAL_ACTIVITY_UPDATE`
- **Quest Auto-Completer**: `WATCH_VIDEO`, `WATCH_VIDEO_ON_MOBILE`, and `PLAY_ON_DESKTOP` quests via `RestAPI`
- **Server Cloner**: Roles, categories, channels, permission overwrites, emojis, and server icon/name cloning
- **Automation**: AFK auto-reply + mention/DM logs, Auto-Reactions, Mimic, Channel/Webhook Mirror, Repeating Auto-Messages, Clipboard Snippets, Text Welcomer

## Build & Install

1. Install devDependencies:
   ```bash
   pnpm install
   ```
2. Build the plugin bundle (`dist/chrolo/index.js` + `dist/chrolo/manifest.json` with SHA-256 hash):
   ```bash
   pnpm build
   ```
3. Install in Revenge (**Settings → Plugins → `+`**) using either:
   - GitHub Pages: `https://chroloxpc.github.io/Chrolo-Revenge-Plugin/chrolo/`
   - Raw GitHub: `https://raw.githubusercontent.com/ChroloxPC/Chrolo-Revenge-Plugin/main/dist/chrolo/`
