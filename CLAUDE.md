# CLAUDE.md

Guidance for Claude Code working in `openrct2-probe`.

## What this is

A reusable tool for letting an AI coding agent **observe and drive OpenRCT2 plugin behavior during development** — the feedback loop that lets Claude "see" what a plugin does in-game without a human watching the screen. It is **plugin-generic**; it was born diagnosing a behavior in `openrct2-colors-manager` (at `~/Developer/Archive/maintain/OpenRCT/openrct2-colors-manager`), but it is not specific to that plugin and lives on its own so any plugin can use it.

## Status: M0 built (live socket bridge)

Milestone **M0** is built and verified: the 🔌 socket bridge plugin (`bridge/src/`) + the dumb CLI client (`client/probe.mjs`) close the live loop (Claude → client → TCP → in-game plugin → JSON reply), proven end-to-end against the real v0.5.2 binary. Channels #2 (CLI screenshot) and #3 (headless harness) are not built yet. **`pape-docs/0003` is the cross-session build log** (roadmap M0–M3 + per-milestone done/verified/learnings) — read it first to see what's built and what's next.

Before writing code, still read `pape-docs/0001` (what actually works — hard-won, don't re-derive) and `pape-docs/0002` (the recommended architecture). See `pape-docs/0000` for the doc roster.

## The design in one breath

Three composable channels: a 🔌 **live socket bridge** plugin (`network.createListener()` TCP, works on the running GUI game), 📸 **CLI `screenshot`** for visual ground-truth, and a 🤖 **headless one-shot harness** for automated repro. Recommended order: bridge + screenshot first, headless harness later. Full rationale and a code skeleton (`pape-docs/probe-bridge-skeleton.js`) are in `0002`.

## 🚨 Load-bearing facts a builder must not relearn the hard way

All confirmed first-hand against `OpenRCT2.app` v0.5.2 (details + evidence in `0001`):

- **`context.captureImage()` HARD-CRASHES a headless process** (SIGABRT in the paint pipeline — no graphics subsystem). Never call it in the tool. All screenshots go through the **CLI `screenshot` subcommand** in a separate process, which is proven safe.
- **Screenshots render only *saved* state, and there is no plugin save-to-file API.** To visually verify a live plugin effect, the effect must first reach a file (a `save` command or a manual GUI save), then screenshot that file.
- **`simulate <park> <ticks>` does not load plugins** — useless for observation. Use `host --headless` (loads plugins, `console.log` → stdout) or the socket bridge.
- **An empty/paused headless server does not fire `interval.tick`** (it's simulation-gated). Do driver work in `main()` (runs once, full `map`/`executeAction` access); use `setInterval` (wall-clock) for any heartbeat.
- **Sockets survive pause** — the socket bridge works on a paused or live game, which is why it's the primary live channel.
- **Hot reload only arms when `network.mode == "none"`** (single-player) — not under `host`. Launch the Mach-O binary directly with redirected stdout to capture `console.log`; `open -a` loses stdout.

## OpenRCT2 references (source of truth)

- Scripting guide: <https://github.com/OpenRCT2/OpenRCT2/blob/master/distribution/scripting/scripting.md>
- Type declarations (`develop`, bleeding edge): <https://github.com/OpenRCT2/OpenRCT2/blob/develop/distribution/scripting/openrct2.d.ts>
- Local test binary: `~/Developer/Archive/maintain/OpenRCT/OpenRCT2.app/Contents/MacOS/OpenRCT2` · user dir `~/Library/Application Support/OpenRCT2/`.

## Toolchain (in place as of M0)

Mirrors colors-manager's minimal stack for the plugin side: **esbuild + `tsc --noEmit`**, with `lib/openrct2.d.ts` pulled from `develop` for types (typecheck against tomorrow's API as a canary — run `npm run download-api` before `npm run typecheck`; the file is gitignored). `npm run build:dev` bundles and copies the plugin straight into the OpenRCT2 `plugin/` dir (path from `config/local-dev.json`, gitignored). The CLI client is plain Node (`net`), kept dumb — the intelligence is in how Claude composes commands. A fresh `npm install` needs `npm approve-scripts esbuild` before builds work.
