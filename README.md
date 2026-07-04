# openrct2-probe

A reusable tool for letting an AI coding agent (Claude Code) **observe and drive OpenRCT2 plugin behavior during development** — the feedback loop that lets Claude "see" what a plugin does in-game without a human watching the screen. Plugin-generic: it was born diagnosing `openrct2-colors-manager`, but nothing here is specific to that plugin.

Three composable channels — a live socket bridge, CLI screenshot verify, and a headless one-shot harness — described below.

## What works today (milestones M0–M3)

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

**Channel #3 — headless one-shot harness (M2).** Automated, human-free, CI-able: boot the game headless, wait for the bridge, run a scripted command sequence over the socket, then guarantee teardown. No new plugin — it drives the _same_ bridge (which M0 proved answers under `host --headless`), so the harness is pure Node orchestration around boot → readiness → teardown.

```text
 node harness/run.mjs "<park>.park" ping '{"cmd":"dumpRides"}' '{"cmd":"save","name":"m2-probe"}'
   → spawns `host <park> --headless`, poll-connects until the bridge answers,
     runs each command, prints the JSON reply array, then SIGTERMs the process
```

## Layout

| Path | What |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `bridge/src/` | The OpenRCT2 bridge plugin (TypeScript, built with esbuild). `bridge.ts` = socket wiring, `framing.ts` = pure NDJSON frame splitter, `protocol.ts` = command dispatch + name sanitization. |
| `client/probe.mjs` | The dumb Node `net` CLI Claude drives over the bridge. Zero dependencies. |
| `client/probeClient.mjs` | The shared loopback client behind `probe.mjs` and the harness: pure `normalizePayload` + async `sendCommand`. |
| `client/shot.mjs` | The dumb CLI that turns a saved `.park` into a PNG via the `screenshot` subcommand. |
| `client/shotArgs.mjs` | Pure zoom-validation and park/out path-resolution helpers `shot.mjs` uses (extracted so they're unit-testable). |
| `client/localConfig.mjs` | Resolves per-machine paths (`OPENRCT2_BIN`, `OPENRCT2_PATH`) from env or `config/local-dev.json`. |
| `harness/session.mjs` | The M2 lifecycle primitive `runHeadlessSession`: boot headless → poll-connect readiness → run commands → guaranteed teardown. Game-coupled, so exercised by the live run, not the unit floor. |
| `harness/run.mjs` | The dumb CLI over `runHeadlessSession`: `node harness/run.mjs <park> [<cmd> …]` → prints the JSON reply array. |
| `test/` | Vitest unit suite over the pure logic (framing, sanitization, error paths, shot args, config). See [Testing](#testing). |
| `build.mjs` | esbuild build. `--dev` copies the bundle straight into the OpenRCT2 `plugin/` dir. |
| `script/downloadAndSaveApiDeclarationFile.js` | Pulls `openrct2.d.ts` from the `develop` branch into `lib/` (typecheck canary). |
| `config/local-dev.json` | Per-machine `OPENRCT2_PATH` + `OPENRCT2_BIN` (gitignored). |
| `.github/workflows/node.js.yml` | CI: `download-api` → `npm ci` → typecheck (against `develop`) → `test:cov` (coverage floor) → build. See [CI](#ci). |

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
node client/probe.mjs '{"cmd":"dumpRide","id":0}'        # curated bundle: colours, shop items, ratings
node client/probe.mjs '{"cmd":"eval","expr":"map.rides.length"}'
```

Override the target with `PROBE_HOST` / `PROBE_PORT` env vars (default `127.0.0.1:35711`).

### Commands

| Command | Reply |
| ---------------------------------------- | --------------------------------------------------------- |
| `ping` | `{ ok, mode, apiVersion }` |
| `dumpRides` (opt. `type`, `name` filter; opt. `verbose`) | `{ rides: [{ id, name, type, classification, status }] }` — with `verbose:true`, each ride is the full `dumpRide` bundle |
| `getRide` (`id`) | one ride summary, or `{ error }` |
| `dumpRide` (`id`) | curated bundle — `{ id, name, type, classification, status, colourSchemes, vehicleColours, price, excitement, intensity, nausea, object:{ name, shopItem, shopItemSecondary } }`, or `{ error }` |
| `trace` (`start` \| `drain` \| `stop`) | `start`/`stop` → `{ ok }`; `drain` → `{ entries: [{ action, ride }] }` — a buffered `action.execute` observer (arm → drive → drain), see below |
| `exec` (`action`, opt. `args`, opt. `mode` = `execute` \| `query`) | `{ result }` — drives a game action and returns its `GameActionResult` in one call (e.g. `{ result: { ride, cost, error } }`), see below |
| `save` (opt. `name`, default `probe-shot`) | `{ ok, name }` — bakes the live park to `save/<name>.park` (via legacy console `save_park`) |
| `eval` (`expr`) | `{ value }` — **dev-only escape hatch**, see below |

### Action trace

To confirm a plugin _reacts_ to a game action, arm the observer, drive the action, then drain the buffer:

```sh
node client/probe.mjs '{"cmd":"trace","start":true}'                 # arm a buffered action.execute observer
node client/probe.mjs '{"cmd":"eval","expr":"context.executeAction(\"parksetname\",{name:park.name})"}'
node client/probe.mjs '{"cmd":"trace","drain":true}'                 # → {"entries":[{"action":"parksetname","ride":null}]}
node client/probe.mjs '{"cmd":"trace","stop":true}'                  # dispose the subscription
```

Each entry is `{ action, ride }` — the ride id resolved from the action result (where `ridecreate` reports its new id), then the args, else `null`. Because `executeAction` runs on a later tick, `drain` on a _subsequent_ call after driving. The buffer is bounded (drops oldest at 1000). It's the leak-proof replacement for hand-injecting a `globalThis.__trace` observer over `eval`.

### Action exec

Drive a game action and get its `GameActionResult` back in **one** round-trip — the structured, safe-subset counterpart to `eval`-ing a `context.executeAction`. `executeAction`'s callback fires on the _next_ game tick, so a raw `eval` returns `undefined` and forces a second probe call; `exec` holds its reply open across that tick:

```sh
# execute (commits) — the new ride id comes back inline, no follow-up dumpRides
node client/probe.mjs '{"cmd":"exec","action":"ridecreate","args":{"rideType":32,"rideObject":0,"entranceObject":0,"colour1":0,"colour2":0,"inspectionInterval":0}}'
# → {"result":{"ride":3,"cost":0,"error":0,"expenditureType":"ride_construction"}}

# query (mode:"query") — "would this be allowed?", no commit
node client/probe.mjs '{"cmd":"exec","action":"parksetname","args":{"name":"New Name"},"mode":"query"}'
# → {"result":{"error":0,"cost":0}}   (park name unchanged)
```

Error results come back too (e.g. `{"result":{"error":3,"errorMessage":"Construction not possible while game is paused!"}}`). `mode` defaults to `execute`. Reach for `exec` first; `eval` stays the escape hatch for anything a named action can't express.

### Screenshot verify

Once state is saved (by the `save` command above, or a manual GUI save), turn it into a PNG:

```sh
node client/shot.mjs probe-shot.park out.png        # a bare park name resolves against <OPENRCT2_PATH>/save/
node client/shot.mjs probe-shot.park out.png 0      # optional zoom (default 1; 0 = full detail, huge)
```

It shells out to `openrct2 screenshot … giant <zoom> 0` and prints the output path; `Read` that PNG. Rotation is fixed at 0 (the giant-screenshot path has a rotation bug for rotations 1–3).

### Headless harness (M2)

For automated, human-free repro, the harness boots the game headless, waits for the bridge, runs a scripted sequence over the socket, and tears the process down — no GUI, self-reaping:

```sh
node harness/run.mjs "Botany Breakers.park" ping '{"cmd":"dumpRides"}'
node harness/run.mjs "my.park" '{"cmd":"save","name":"m2-probe"}'   # then shot.mjs m2-probe.park … to see it
```

It prints a JSON array of replies (one per command). A bridge `{ error }` reply is a valid answer; it exits non-zero only if the game never became ready, a path/config is wrong, or a command's transport failed. Because a `save` persists to `save/<name>.park`, the natural pairing is `harness/run.mjs … save` then `client/shot.mjs` on the saved park — channel #3 feeding channel #2 with no human in the loop.

⚠️ **`eval` executes arbitrary expressions against live game state.** It's safe here only because the listener is loopback-bound and this is a local dev tool driving your own game. It **must not** ship in a distributed or hosted build. Not for production.

🚫 The bridge never calls `context.captureImage()` — it hard-crashes a headless process (SIGABRT in the paint pipeline, which a headless server has no graphics subsystem for). All visuals go through the CLI `screenshot` subcommand (`client/shot.mjs`) on a saved file instead.

## Testing

```sh
npm test          # vitest run — the pure-logic unit suite
npm run test:watch
npm run test:cov  # with a v8 coverage report (hard floor enforced)
```

The suite (`test/`) covers the logic with real edge cases that regresses silently and needs no running game: NDJSON **frame-splitting** (`framing.ts`), park-name **sanitization**, **exec argument validation** and protocol **error paths** (`protocol.ts`), the **deferred-reply one-shot** (`deferred.ts`), **shot** zoom/path resolution (`shotArgs.mjs`), **config** precedence (`localConfig.mjs`), and the client's **payload normalization + socket round-trip** (`probeClient.mjs` — `sendCommand` tested against a throwaway local `net` server, since it's plain loopback TCP, not game-coupled). The live-game command bodies (`ping`/`dumpRides`/`save`/`eval`/`exec`) and the game-coupled `harness/session.mjs` are **not** unit-tested — that's integration ground the headless harness (M2) covers by driving the real game.

## CI

`.github/workflows/node.js.yml` runs on every push/PR to `main`, mirroring the toolchain gates locally in one clean-install pass: `download-api` → `npm ci` → `typecheck` → `test:cov` → `build`. Two things earn their place beyond a plain build:

- **Typecheck against `develop`.** CI re-fetches `lib/openrct2.d.ts` from OpenRCT2's bleeding-edge branch and typechecks against it, so an upstream API change that will break the plugin shows up as a red build _before_ it ships — a canary, not a pin.
- **`test:cov`, not `test`.** CI enforces the 100-line coverage floor, so a Node-testable line landing without a test fails the build.

The workflow runs no OpenRCT2 binary — the real-game integration (channels #2/#3) is driven locally by the harness, not on the runner.

## Roadmap

- **M0 ✅ Live socket bridge + CLI client.**
- **M1 ✅ CLI screenshot verify.** Visual ground truth: `save` over the bridge → `openrct2 screenshot` on the saved park → `Read` the PNG.
- **M2 ✅ Headless one-shot harness.** `harness/run.mjs <park> [<cmd> …]` boots `host --headless`, poll-connects for bridge readiness, drives a scripted sequence over the socket, prints the JSON reply array, and guarantees teardown. No new plugin — pure Node orchestration around the existing bridge.
- **M3 ✅ CI.** GitHub Actions runs `download-api` → `npm ci` → typecheck → `test:cov` → build on every push/PR to `main`. Bundled `.park` fixtures were **cut** deliberately: the harness takes the park as an argument, CI runs no game binary, and a committed park blob would be license-murky dead weight. See [CI](#ci).

## License

GPL-3.0.
