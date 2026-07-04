# OpenRCT2 plugin dev — the `openrct2-probe` observation tool is available

This file is a **back-pointer**, not project docs. It lives in the `openrct2-probe` repo and is meant to be symlinked into your OpenRCT2 plugin projects as their `CLAUDE.md`, so every Claude session started in such a project learns that a purpose-built tool exists for **watching and driving plugin behavior in-game without a human at the screen**. Reach for it instead of asking a human to eyeball the game. It's coupled to what's actually built in the probe repo, so it's tracked there rather than copied loosely into each project.

## What it is

`openrct2-probe` is a plugin-generic dev harness with three composable channels:

1. 🔌 **Live socket bridge** — a tiny in-game plugin opens a loopback TCP listener; drive it from a dumb CLI to query/manipulate live state. Works on the running GUI game you're playing *and* on a headless server (OpenRCT2 services sockets every frame regardless of pause).
2. 📸 **Screenshot verify** — turn a saved `.park` into a PNG you can `Read` (the visual ground truth a text-only channel can't give you).
3. 🤖 **Headless one-shot harness** — boot the game headless, run a scripted command sequence over the bridge, tear the process down. Deterministic, human-free, CI-able — the regression-test form.

Full design, command reference, and hard-won gotchas live in the probe repo's own `README.md` and `CLAUDE.md` — read those before leaning on it.

## Using it (from a plugin project)

One-time setup: the bridge plugin must be built into the game's `plugin/` dir, and the probe repo's `config/local-dev.json` must hold this machine's `OPENRCT2_PATH` + `OPENRCT2_BIN`.

```sh
P=/path/to/openrct2-probe   # wherever you cloned the probe repo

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

## 🔬 Techniques & gotchas (learned by using it)

Patterns that work *today* with the `eval`/`dumpRides` primitives — reach for these before assuming the probe can't do something.

- 🛰️ **Trace which actions a plugin fires — use `trace`.** The direct way to confirm a plugin *reacts* to something (e.g. "does it recolor on `ridecreate`?"): `{"cmd":"trace","start":true}` arms a buffered `action.execute` observer, then drive the action, then `{"cmd":"trace","drain":true}` returns the buffered entries (each `{action, ride}`, ride resolved from the action result then args) and clears the buffer; `{"cmd":"trace","stop":true}` disposes the subscription. Your observer runs alongside the plugin's own subscription, so nested actions the plugin fires show up right after the one you drove. Because `executeAction` runs on a later tick, `drain` on a *subsequent* probe call after driving. The buffer is bounded (drops oldest at 1000) so a long trace can't balloon memory. *Fallback:* if you need something the entry doesn't carry, inject your own observer via `eval` (`globalThis.__trace=[]; globalThis.__traceSub=context.subscribe('action.execute', e => globalThis.__trace.push(e.action));` → later `eval` → `JSON.stringify(globalThis.__trace)`; dispose + clear the global when done).
- 🏗️ **Drive a creation hook without physically placing anything** — `executeAction('ridecreate', {rideType, rideObject, entranceObject, colour1, colour2, inspectionInterval})` creates the ride *entity* and fires the action, so a creation-subscribed plugin reacts — no footprint/track placement needed. It leaves an orphan ride (no map presence, invisible to screenshots and the in-game stall list); clean up with `executeAction('ridedemolish', {ride, modifyType:0})`.
- ⚡️ **Drive an action and get its result in one call — use `exec`.** `{"cmd":"exec","action":"ridecreate","args":{…}}` returns the action's `GameActionResult` inline, e.g. `{"result":{"ride":3,"cost":0,"error":0}}` (error results come back too, e.g. `{"error":3,"errorMessage":…}`). `{"cmd":"exec","action":…,"mode":"query"}` runs `queryAction` (would-this-be-allowed, **no commit**) instead of `executeAction`. Reach for `exec` first; it's the structured, safe subset — `eval` stays the escape hatch. *Underlying fact (why exec exists):* `executeAction`'s callback fires on the **next game tick**, so a raw `eval` that executes an action returns `undefined` and forces a second probe call to read the result; `exec` holds its reply open across that tick so you don't have to.
- 🔍 **Reading a ride's useful fields — use `dumpRide`.** `{"cmd":"dumpRide","id":N}` returns a curated bundle (both colour arrays, stall/admission `price`, the excitement/intensity/nausea trio, and the ride `object`'s name + shop items); `{"cmd":"dumpRides","verbose":true}` returns that bundle for every ride. Reach for these before `eval`. *Why the command exists:* you can't discover a ride's fields by poking — `Object.keys(ride)` is `[]` (the API exposes properties as prototype getters, not own-enumerable), so a curated field set is the only legible way to read them. The bundle surfaces the mapping found the hard way: a ride's set body colour is `colourSchemes[0].main` (what appearance action `type:0` writes), **not** `vehicleColours[0].body` (which stays at the object default). `eval` remains the escape hatch for a field the bundle doesn't carry.
- ⏸️ **`context.paused` is a writable boolean in single-player, and *most* game actions process even while paused** — you don't need to unpause to drive or observe them; set `context.paused=false` only when you want a visible sim tick. ⚠️ **Exception: construction actions are pause-gated.** `ridedemolish` while paused returns `{"error":3,"errorMessage":"Construction not possible while game is paused!"}` — yet `ridecreate` (also construction-flavoured) *does* fire paused, so don't assume by category. When an `exec`/`executeAction` comes back with that error, unpause (`context.paused=false`), drive it, then restore the prior pause state.
- 🎯 **Isolate a decision branch by fixture choice** — to prove a specific code path fired without reading internal state, pick a fixture where *only* that path can produce the observed effect. E.g. to confirm a "secondary shop-item takes priority" rule, build a dual-item stall whose *primary* item is unmanaged and *secondary* is managed: any recolor at all can then only have come from the secondary match.
