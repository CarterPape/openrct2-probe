# openrct2-probe

A reusable tool for letting an AI coding agent (Claude Code) **observe and drive OpenRCT2 plugin behavior during development** — the feedback loop that lets Claude "see" what a plugin does in-game without a human watching the screen. Plugin-generic: it was born diagnosing `openrct2-colors-manager`, but nothing here is specific to that plugin.

The design lives in `pape-docs/` (`0001` = what was proven first-hand, `0002` = the three-channel architecture, `0003` = build progress). Start there.

## What works today (milestones M0–M1)

**Channel #1 — live socket bridge (M0).** A tiny in-game plugin opens a loopback TCP listener; a dumb CLI client sends one JSON command and prints the JSON reply. Works on the live GUI game you're playing _and_ on a headless server, because OpenRCT2 services sockets every frame regardless of pause.

```text
 Claude → node client/probe.mjs '{"cmd":"dumpRides"}' → TCP 127.0.0.1:35711 → bridge plugin → JSON reply
```

**Channel #2 — CLI screenshot verify (M1).** Visual ground truth: Claude turns the current park into a PNG it can Read. The CLI `screenshot` subcommand only renders _saved_ state, and there's no plugin save-to-file _action_ — so the bridge `save` command reaches OpenRCT2's legacy console (`save_park`) to bake live state to a `.park` file first. The composed loop:

```text
 drive an effect (executeAction / eval over the bridge)
   → node client/probe.mjs '{"cmd":"save","name":"probe-shot"}'   # → save/probe-shot.park
   → node client/shot.mjs probe-shot.park out.png                 # → giant PNG via the screenshot subcommand
   → Read out.png                                                 # Claude sees the result
```

## Layout

| Path | What |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `bridge/src/` | The OpenRCT2 bridge plugin (TypeScript, built with esbuild). `bridge.ts` = socket wiring, `framing.ts` = pure NDJSON frame splitter, `protocol.ts` = command dispatch + name sanitization. |
| `client/probe.mjs` | The dumb Node `net` CLI Claude drives over the bridge. Zero dependencies. |
| `client/shot.mjs` | The dumb CLI that turns a saved `.park` into a PNG via the `screenshot` subcommand. |
| `client/shotArgs.mjs` | Pure zoom-validation and park/out path-resolution helpers `shot.mjs` uses (extracted so they're unit-testable). |
| `client/localConfig.mjs` | Resolves per-machine paths (`OPENRCT2_BIN`, `OPENRCT2_PATH`) from env or `config/local-dev.json`. |
| `test/` | Vitest unit suite over the pure logic (framing, sanitization, error paths, shot args, config). See [Testing](#testing). |
| `build.mjs` | esbuild build. `--dev` copies the bundle straight into the OpenRCT2 `plugin/` dir. |
| `script/downloadAndSaveApiDeclarationFile.js` | Pulls `openrct2.d.ts` from the `develop` branch into `lib/` (typecheck canary). |
| `config/local-dev.json` | Per-machine `OPENRCT2_PATH` + `OPENRCT2_BIN` (gitignored). |
| `pape-docs/` | Design + build-progress notes. |

## Setup

```sh
npm install
npm run download-api      # fetch lib/openrct2.d.ts from OpenRCT2 develop (gitignored)
npm run typecheck         # tsc --noEmit against the develop d.ts
```

`config/local-dev.json` points at the OpenRCT2 user dir (parent of `plugin/` and `save/`) and the OpenRCT2 binary (for the screenshot subcommand):

```json
{
  "OPENRCT2_PATH": "/Users/you/Library/Application Support/OpenRCT2",
  "OPENRCT2_BIN": "/path/to/OpenRCT2.app/Contents/MacOS/OpenRCT2"
}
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
| `save` (opt. `name`, default `probe-shot`) | `{ ok, name }` — bakes the live park to `save/<name>.park` (via legacy console `save_park`) |
| `eval` (`expr`) | `{ value }` — **dev-only escape hatch**, see below |

### Screenshot verify

Once state is saved (by the `save` command above, or a manual GUI save), turn it into a PNG:

```sh
node client/shot.mjs probe-shot.park out.png        # a bare park name resolves against <OPENRCT2_PATH>/save/
node client/shot.mjs probe-shot.park out.png 0      # optional zoom (default 1; 0 = full detail, huge)
```

It shells out to `openrct2 screenshot … giant <zoom> 0` and prints the output path; `Read` that PNG. Rotation is fixed at 0 (the giant-screenshot path has a rotation bug for 1–3, `pape-docs/0001`).

⚠️ **`eval` executes arbitrary expressions against live game state.** It's safe here only because the listener is loopback-bound and this is a local dev tool driving your own game. It **must not** ship in a distributed or hosted build. Not for production.

🚫 The bridge never calls `context.captureImage()` — it hard-crashes a headless process (see `pape-docs/0001`). All visuals go through the CLI `screenshot` subcommand (`client/shot.mjs`) on a saved file instead.

## Testing

```sh
npm test          # vitest run — the pure-logic unit suite
npm run test:watch
npm run test:cov  # with a v8 coverage report (hard floor enforced)
```

The suite (`test/`) covers the logic with real edge cases that regresses silently and needs no running game: NDJSON **frame-splitting** (`framing.ts`), park-name **sanitization** and protocol **error paths** (`protocol.ts`), **shot** zoom/path resolution (`shotArgs.mjs`), and **config** precedence (`localConfig.mjs`). The deliberately-dumb I/O glue and the live-game command bodies (`ping`/`dumpRides`/`save`/`eval`) are **not** unit-tested — that's integration ground the headless harness (M2) covers by driving the real game. See `pape-docs/0004`.

## Roadmap

- **M0 ✅ Live socket bridge + CLI client.**
- **M1 ✅ CLI screenshot verify.** Visual ground truth: `save` over the bridge → `openrct2 screenshot` on the saved park → `Read` the PNG.
- **M2 — Headless one-shot harness.** Boot a fixture `.park` headless, repro + dump JSON, wrapper parses. (M0 already proved the bridge answers under headless host, which is a running start.)
- **M3 — Fixtures, docs, CI.**

See `pape-docs/0003` for live progress.

## License

GPL-3.0.
