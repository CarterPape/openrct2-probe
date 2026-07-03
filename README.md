# openrct2-probe

A reusable tool for letting an AI coding agent (Claude Code) **observe and drive OpenRCT2 plugin behavior during development** — the feedback loop that lets Claude "see" what a plugin does in-game without a human watching the screen. Plugin-generic: it was born diagnosing `openrct2-colors-manager`, but nothing here is specific to that plugin.

The design lives in `pape-docs/` (`0001` = what was proven first-hand, `0002` = the three-channel architecture, `0003` = build progress). Start there.

## What works today (milestone M0)

The **live socket bridge** (channel #1): a tiny in-game plugin opens a loopback TCP listener; a dumb CLI client sends one JSON command and prints the JSON reply. Works on the live GUI game you're playing _and_ on a headless server, because OpenRCT2 services sockets every frame regardless of pause.

```text
 Claude → node client/probe.mjs '{"cmd":"dumpRides"}' → TCP 127.0.0.1:35711 → bridge plugin → JSON reply
```

## Layout

| Path | What |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `bridge/src/` | The OpenRCT2 bridge plugin (TypeScript, built with esbuild). Opens the listener, dispatches commands. |
| `client/probe.mjs` | The dumb Node `net` CLI Claude drives. Zero dependencies. |
| `build.mjs` | esbuild build. `--dev` copies the bundle straight into the OpenRCT2 `plugin/` dir. |
| `script/downloadAndSaveApiDeclarationFile.js` | Pulls `openrct2.d.ts` from the `develop` branch into `lib/` (typecheck canary). |
| `config/local-dev.json` | Per-machine `OPENRCT2_PATH` (gitignored). |
| `pape-docs/` | Design + build-progress notes. |

## Setup

```sh
npm install
npm run download-api      # fetch lib/openrct2.d.ts from OpenRCT2 develop (gitignored)
npm run typecheck         # tsc --noEmit against the develop d.ts
```

`config/local-dev.json` points at the OpenRCT2 user dir (parent of `plugin/`):

```json
{ "OPENRCT2_PATH": "/Users/you/Library/Application Support/OpenRCT2" }
```

## Use

Build the plugin into the game's `plugin/` dir, then drive it from the client:

```sh
npm run build:dev                          # bundles + copies openrct2-probe-bridge_dev.js into plugin/
# ...launch OpenRCT2 (GUI single-player for hot-reload, or `host <park> --headless`)...
node client/probe.mjs ping                 # {"ok":true,"mode":"normal","apiVersion":114}
node client/probe.mjs '{"cmd":"dumpRides"}'
node client/probe.mjs '{"cmd":"dumpRides","type":32}'   # filter by ride type
node client/probe.mjs '{"cmd":"getRide","id":0}'
node client/probe.mjs '{"cmd":"eval","expr":"map.rides.length"}'
```

Override the target with `PROBE_HOST` / `PROBE_PORT` env vars (default `127.0.0.1:35711`).

### Commands

| Command | Reply |
| ---------------------------------------- | --------------------------------------------------------- |
| `ping` | `{ ok, mode, apiVersion }` |
| `dumpRides` (opt. `type`, `name` filter) | `{ rides: [{ id, name, type, classification, status }] }` |
| `getRide` (`id`) | one ride summary, or `{ error }` |
| `eval` (`expr`) | `{ value }` — **dev-only escape hatch**, see below |

⚠️ **`eval` executes arbitrary expressions against live game state.** It's safe here only because the listener is loopback-bound and this is a local dev tool driving your own game. It **must not** ship in a distributed or hosted build. Not for production.

🚫 The bridge never calls `context.captureImage()` — it hard-crashes a headless process (see `pape-docs/0001`). Visual verification (channel #2, not yet built) goes through the CLI `screenshot` subcommand on a saved file instead.

## Roadmap

- **M0 ✅ Live socket bridge + CLI client** (this milestone).
- **M1 — CLI screenshot verify.** Visual ground truth via `openrct2 screenshot` on a saved park.
- **M2 — Headless one-shot harness.** Boot a fixture `.park` headless, repro + dump JSON, wrapper parses. (M0 already proved the bridge answers under headless host, which is a running start.)
- **M3 — Fixtures, docs, CI.**

See `pape-docs/0003` for live progress.

## License

GPL-3.0.
