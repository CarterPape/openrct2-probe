# CLAUDE.md

Guidance for Claude Code working in `openrct2-probe`.

## What this is

A (not-yet-built) reusable tool for letting an AI coding agent **observe and drive OpenRCT2 plugin behavior during development** — the feedback loop that lets Claude "see" what a plugin does in-game without a human watching the screen. It is **plugin-generic**; it was born diagnosing a behavior in `openrct2-colors-manager` (at `~/Developer/Archive/maintain/OpenRCT/openrct2-colors-manager`), but it is not specific to that plugin and lives on its own so any plugin can use it.

## Status: design-only

Nothing is built yet. This repo currently holds **only the design**, captured in `pape-docs/` after a first-hand feasibility spike. Before writing any code, read `pape-docs/0001` (what actually works — hard-won, don't re-derive) and `pape-docs/0002` (the recommended architecture). See `pape-docs/0000` for the doc roster.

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

## Toolchain (when built)

Mirror colors-manager's minimal stack for the plugin side: **esbuild + `tsc --noEmit`**, with `lib/openrct2.d.ts` pulled from `develop` for types (typecheck against tomorrow's API as a canary). The CLI client can be plain Node (`net`). Keep the client dumb — the intelligence is in how Claude composes commands.
