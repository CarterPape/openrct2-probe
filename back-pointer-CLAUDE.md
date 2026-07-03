# OpenRCT2 plugin dev — the `openrct2-probe` observation tool is available

This file is a **back-pointer**, not project docs. It's git-tracked in `openrct2-probe` (at `~/Developer/openrct2-probe`) and symlinked in as `~/Developer/Archive/maintain/OpenRCT/CLAUDE.md`, so every Claude session started in an OpenRCT2 plugin project under that directory learns that a purpose-built tool exists for **watching and driving plugin behavior in-game without a human at the screen**. Reach for it instead of asking Carter to eyeball the game. It's coupled to what's actually built in the probe repo, so it's tracked there rather than living as a loose file here.

## What it is

`openrct2-probe` is a plugin-generic dev harness with three composable channels:

1. 🔌 **Live socket bridge** — a tiny in-game plugin opens a loopback TCP listener; drive it from a dumb CLI to query/manipulate live state. Works on the running GUI game you're playing *and* on a headless server (OpenRCT2 services sockets every frame regardless of pause).
2. 📸 **Screenshot verify** — turn a saved `.park` into a PNG you can `Read` (the visual ground truth a text-only channel can't give you).
3. 🤖 **Headless one-shot harness** — boot the game headless, run a scripted command sequence over the bridge, tear the process down. Deterministic, human-free, CI-able — the regression-test form.

Full design, command reference, and hard-won gotchas live in the probe repo's own `CLAUDE.md`, `README.md`, and `pape-docs/` — read those before leaning on it.

## Using it (from a plugin project)

One-time setup: the bridge plugin must be built into the game's `plugin/` dir, and `~/Developer/openrct2-probe/config/local-dev.json` must hold this machine's `OPENRCT2_PATH` + `OPENRCT2_BIN`.

```sh
P=~/Developer/openrct2-probe

# Build the bridge plugin into the game's plugin/ dir (once, and after any probe change)
( cd "$P" && npm run build:dev )

# --- live game (GUI single-player, or `host <park> --headless`) ---
node "$P"/client/probe.mjs ping                                        # {"ok":true,"mode":…,"apiVersion":…}
node "$P"/client/probe.mjs '{"cmd":"dumpRides","type":32}'             # query live state (opt. type/name filter)
node "$P"/client/probe.mjs '{"cmd":"eval","expr":"map.rides.length"}'  # dev-only escape hatch (loopback)
node "$P"/client/probe.mjs '{"cmd":"save","name":"probe-shot"}'        # bake live state → save/probe-shot.park

# --- visual check ---
node "$P"/client/shot.mjs probe-shot.park out.png                      # → PNG path to Read (a bare name resolves in save/)

# --- fully automated repro (no human, self-reaping) ---
node "$P"/harness/run.mjs "<park>.park" ping '{"cmd":"dumpRides"}' '{"cmd":"save","name":"repro"}'
```

## 🚨 Load-bearing facts (don't relearn the hard way)

- 🚫 **Never `context.captureImage()`** — it hard-crashes a headless process (SIGABRT in the paint pipeline). All visuals go through the CLI `screenshot` subcommand (`shot.mjs`) on a *saved* file.
- 📸 **Screenshots render only *saved* state.** To see a live effect, bake it to a `.park` first (the bridge `save` command does this via the legacy console `save_park`), then screenshot that file.
- 🔌 The bridge's `eval` command runs arbitrary expressions against live game state; it's loopback-only dev tooling and **must never ship** in a plugin bundle.

The probe is a *development* aid — none of it belongs in a shipped plugin.
