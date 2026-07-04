# CLAUDE.md

Guidance for Claude Code working in `openrct2-probe`.

## What this is

A reusable tool for letting an AI coding agent **observe and drive OpenRCT2 plugin behavior during development** — the feedback loop that lets Claude "see" what a plugin does in-game without a human watching the screen. It is **plugin-generic**; it was born diagnosing a behavior in `openrct2-colors-manager`, but it is not specific to that plugin and lives on its own so any plugin can use it.

## Status: M0–M3 built (socket bridge + screenshot verify + headless harness + CI) + unit suite — build plan complete

Milestones **M0**, **M1**, and **M2** are built and verified end-to-end against the real v0.5.2 binary. **M0** = the 🔌 socket bridge plugin (`bridge/src/`) + the dumb CLI client (`client/probe.mjs`) closing the live loop (Claude → client → TCP → in-game plugin → JSON reply). **M1** = the 📸 screenshot channel: the bridge `save` command bakes live state to a `.park` (via legacy console `save_park`), then `client/shot.mjs` shells out to the `screenshot` subcommand so Claude can `Read` the PNG. **M2** = the 🤖 headless one-shot harness (`harness/`): `runHeadlessSession` boots `host --headless`, poll-connects for bridge readiness, drives a scripted command sequence over the socket, and guarantees teardown — no new plugin, just Node orchestration around the existing bridge (M0 proved it answers headless). **M3** = ⚙️ CI (`.github/workflows/node.js.yml`): `download-api` → `npm ci` → typecheck (against `develop`) → `test:cov` (100-line floor) → build, on push/PR to `main`. Bundled `.park` fixtures were **cut** — the park is a harness argument, CI runs no game binary, and a committed park blob would be license-murky dead weight. The build plan (M0–M3) is now complete.

A focused 🧪 **unit test suite** (Vitest) locks the pure logic — NDJSON frame-splitting, park-name sanitization, protocol error paths, shot args, config precedence, payload normalization + the socket round-trip (`sendCommand`, tested against a throwaway local server). Run it with `npm test`. Integration/behavioral testing is the harness's job: M2's live run drives the real game headless and asserts on outputs (the `harness/session.mjs` orchestration is game-coupled, so it's covered there, not by the unit floor).

Machine-local reading-order notes for the (gitignored) `pape-docs/` scratch live in an optional `CLAUDE.local.md`:

@CLAUDE.local.md

## The design in one breath

Three composable channels: a 🔌 **live socket bridge** plugin (`network.createListener()` TCP, works on the running GUI game), 📸 **CLI `screenshot`** for visual ground-truth, and a 🤖 **headless one-shot harness** for automated repro. Built in that order (bridge + screenshot first, harness last); all three now exist. The harness (M2) deliberately **reuses** the bridge over the socket rather than adding a driver plugin — `harness/session.mjs` owns only boot → readiness → teardown, and `client/probeClient.mjs` (`normalizePayload` + `sendCommand`) is the shared loopback client behind both `probe.mjs` and the harness.

## 🚨 Load-bearing facts a builder must not relearn the hard way

All confirmed first-hand against `OpenRCT2.app` v0.5.2:

- **`context.captureImage()` HARD-CRASHES a headless process** (SIGABRT in the paint pipeline — no graphics subsystem). Never call it in the tool. All screenshots go through the **CLI `screenshot` subcommand** in a separate process, which is proven safe.
- **Screenshots render only *saved* state.** There is no save-to-file *action* (`context.executeAction` has none), but a plugin *can* save via the legacy console: `console.executeLegacy("save_park <name>")` writes `save/<name>.park` — this is what the bridge `save` command does (verified M1). So to visually verify a live effect: drive it → `save` → screenshot that file → `Read`.
- **`simulate <park> <ticks>` does not load plugins** — useless for observation. Use `host --headless` (loads plugins, `console.log` → stdout) or the socket bridge.
- **An empty/paused headless server does not fire `interval.tick`** (it's simulation-gated). Do driver work in `main()` (runs once, full `map`/`executeAction` access); use `setInterval` (wall-clock) for any heartbeat.
- **Sockets survive pause** — the socket bridge works on a paused or live game, which is why it's the primary live channel.
- **Hot reload only arms when `network.mode == "none"`** (single-player) — not under `host`. Launch the Mach-O binary directly with redirected stdout to capture `console.log`; `open -a` loses stdout.

## OpenRCT2 references (source of truth)

- Scripting guide: <https://github.com/OpenRCT2/OpenRCT2/blob/master/distribution/scripting/scripting.md>
- Type declarations (`develop`, bleeding edge): <https://github.com/OpenRCT2/OpenRCT2/blob/develop/distribution/scripting/openrct2.d.ts>
- Local test binary + OpenRCT2 user dir: per-machine paths live in `config/local-dev.json` (`OPENRCT2_BIN` / `OPENRCT2_PATH`, gitignored). The user dir is the standard `~/Library/Application Support/OpenRCT2/` on macOS.

## Toolchain (in place as of M0)

Mirrors colors-manager's minimal stack for the plugin side: **esbuild + `tsc --noEmit`**, with `lib/openrct2.d.ts` pulled from `develop` for types (typecheck against tomorrow's API as a canary — run `npm run download-api` before `npm run typecheck`; the file is gitignored). `npm run build:dev` bundles and copies the plugin straight into the OpenRCT2 `plugin/` dir (path from `config/local-dev.json`, gitignored). The CLI clients are plain zero-dep Node, kept dumb — `client/probe.mjs` (`net` socket) and `client/shot.mjs` (shells out to the `screenshot` subcommand); the intelligence is in how Claude composes them. `config/local-dev.json` holds both `OPENRCT2_PATH` (user dir) and `OPENRCT2_BIN` (binary for screenshots), resolved via `client/localConfig.mjs`. A fresh `npm install` needs `npm approve-scripts esbuild` before builds work (twice now: the project's own esbuild *and* the copy Vitest pulls in).

## Testing (🧪 Vitest, added pre-M2)

The runner is **Vitest** (`npm test` = `vitest run`, `npm run test:cov` for coverage), chosen over the community's AVA habit because its esbuild transform mirrors the plugin's real `build.mjs` build and it folds runner + TS + watch + coverage into one config. The suite tests logic that runs **under Node** — mostly pure, plus `sendCommand`'s loopback socket (which isn't game-coupled, so it's tested against a throwaway `net.createServer`, not ignored). The prep-seam splits keep imports side-effect-free: `bridge/src/framing.ts` (pure `feed()` frame splitter), `bridge/src/protocol.ts` (`dispatch`/`handleLine`/`safeParkName` + the pure field/event projectors `buildRideBundle`/`traceEntryFrom`/`parseExecArgs`; the command bodies read game globals but only when *called*), `bridge/src/traceBuffer.ts` (the pure bounded FIFO behind the `trace` command), `bridge/src/deferred.ts` (the `DEFERRED` frozen-object sentinel + `makeDeferredResponder` one-shot behind `exec`'s deferred reply), `client/shotArgs.mjs` (pure `validateZoom`/`resolvePark`/`resolveOut`), and `client/probeClient.mjs` (`normalizePayload` + `sendCommand`). The deferred-reply contract (pape-doc 0008): `dispatch`/`handleLine` take an optional `respond` callback and may return `DEFERRED` instead of a `Reply`; `exec` uses it to answer across a game tick, while every sync command returns its `Reply` unchanged, so this contract left all pre-existing protocol tests valid. When adding testable logic, extract the pure/Node-testable part rather than mocking the OpenRCT2 API. Coverage has a **hard floor of 100 (lines)** in `vitest.config.ts` scoped to those files. The denominator is kept all-coverable by `/* v8 ignore */`ing only code that's **game-coupled** — `protocol.ts`'s live-game command bodies (`ping`/`dumpRides`/`save`/`eval`, the ride-retrieval in `getRide`/`dumpRide`, `trace`'s `subscribe`/`dispose`, and `exec`'s `context.executeAction`/`queryAction` call) run in QuickJS, never under Vitest's V8, so they can't be unit-covered even in principle. A subtlety learned building `trace`: v8-ignore the **whole** game-coupled `if` (condition through closing brace), not just its body — a block that's never *entered* under Vitest leaves its brace line uncovered. The Node analog: `harness/session.mjs` needs the real binary + a park, so it lives *outside* the include entirely (like `shot.mjs`'s spawn glue) and is covered by M2's live run, not the floor. The rule this buys: a drop below 100 always means a Node-testable line went untested → **add a test, never lower the floor**; only game-coupled code may be `v8 ignore`d or excluded, with cause. OpenRCT2-Mocks is intentionally *not* a dependency; add it only if a future case truly needs injected globals under Node.
