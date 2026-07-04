// The bridge's command layer: parse a line, dispatch it, return a JSON-serialisable reply. Extracted from bridge.ts so the framing, sanitization, and error-path branches are testable without a live socket (pape-doc 0004).
// The command bodies that read live game state (dumpRides/getRide/save/eval/exec) still reference ambient globals (map/context/console/eval), but only when *called* — importing this module touches no game globals (the module-level trace buffer is just an empty array), so tests can drive the pure branches with no game running.

import { DEFERRED, makeDeferredResponder } from "./deferred";
import { createTraceBuffer } from "./traceBuffer";

// A command is `{ cmd: string, ...args }`; a reply is any JSON-serialisable object. Both directions are newline-delimited over the raw TCP stream (see framing.ts).
export interface Command {
    cmd: string;
    [key: string]: unknown;
}

export type Reply = Record<string, unknown>;

// The optional callback the socket loop hands to dispatch/handleLine so a command whose result lands on a later game tick (exec) can reply out-of-band; sync commands ignore it and return their Reply as before (pape-doc 0008/0009).
export type Responder = (reply: Reply) => void;

// Sanitise a requested park name into one that can't escape the save dir: default when empty, then collapse anything outside [A-Za-z0-9._-] to "_". The `../../etc/pwn ed` → `.._.._etc_pwn_ed` contract that the `save` command depends on.
export function safeParkName(name: unknown): string {
    const requested =
        typeof name === "string" && name.length > 0 ? name : "probe-shot";
    return requested.replace(/[^A-Za-z0-9._-]/g, "_");
}

// Curated "useful fields" bundle for one ride/shop/facility — the richer counterpart to summariseRide's identity-only snapshot (pape-doc 0007). It's a superset of the summary (keeps id/name/type/classification/status) plus the fields callers used to hand-`eval`: the two colour arrays, the stall/admission prices, the rating trio, and the ride object's name + shop items.
// PURE by construction — it only reads properties off the ride handed to it, so it's unit-tested with a stub ride (no game running), and its test pins the known-good field set. In particular it surfaces `colourSchemes` (where a `type:0` appearance action writes the body colour, `colourSchemes[0].main`) rather than the `vehicleColours[0].body` that the object-default trap tempts you toward. Retrieval of the live ride (map.getRide/map.rides) stays game-coupled and v8-ignored below; only the field selection is pure.
export function buildRideBundle(ride: Ride): Reply {
    return {
        id: ride.id,
        name: ride.name,
        type: ride.type,
        classification: ride.classification,
        status: ride.status,
        colourSchemes: ride.colourSchemes,
        vehicleColours: ride.vehicleColours,
        price: ride.price,
        excitement: ride.excitement,
        intensity: ride.intensity,
        nausea: ride.nausea,
        object: {
            name: ride.object.name,
            shopItem: ride.object.shopItem,
            shopItemSecondary: ride.object.shopItemSecondary,
        },
    };
}

// One buffered `trace` entry (pape-doc 0006): the action's name plus the ride it touched, if any.
export interface TraceEntry {
    action: string;
    ride: number | null;
}

// Map an action.execute event to a compact trace entry. Resolves the ride id from the same dual source plugins use — the action *result* first (a ridecreate reports its new id there), then the *args* — falling back to null when neither carries one.
// PURE: it only reads the event handed to it, so it's unit-tested with a stub event; the live context.subscribe that produces real events is game-coupled and lives in the trace command body below. The base GameActionResult/args types don't declare `ride` (it's on subtypes like RideCreateActionResult), so we read it through a narrow cast.
export function traceEntryFrom(e: GameActionEventArgs): TraceEntry {
    const result = e.result as { ride?: number } | undefined;
    const args = e.args as { ride?: number } | undefined;
    return { action: e.action, ride: result?.ride ?? args?.ride ?? null };
}

// The validated shape of an `exec` command, or an error reply (pape-doc 0008). `mode` picks queryAction ("would this be allowed?", no commit) vs executeAction (commit); it defaults to execute.
export interface ExecArgs {
    action: string;
    args: object;
    mode: "execute" | "query";
}

// Validate + normalise an `exec` command into an ExecArgs, or return an `{error}` reply. PURE — it only reads the request, so it's the unit-tested seam; the game call it feeds (context.executeAction/queryAction) is game-coupled and v8-ignored in the exec case below.
// Defaults: `args` → {} when absent; `mode` → "execute" when absent. Rejects a non-string/empty action, a non-object (or null/array) args, and any mode other than execute|query.
// The return is a discriminated union (ExecArgs vs an explicit `{error}`), NOT `ExecArgs | Reply` — a Reply's index signature would let the `"error" in parsed` guard in dispatch fail to narrow, leaving `parsed.action` typed `unknown`. The explicit error shape makes the false branch narrow cleanly to ExecArgs.
export function parseExecArgs(req: Command): ExecArgs | { error: string } {
    if (typeof req.action !== "string" || req.action.length === 0)
        return { error: "exec needs a string action" };
    const mode = req.mode ?? "execute";
    if (mode !== "execute" && mode !== "query")
        return { error: "exec mode must be execute|query" };
    // Default only when the key is truly absent (=== undefined), NOT via `??`: `null ?? {}` would silently accept an explicit `args:null`, but null is a present-but-invalid value we want to reject.
    const args = req.args === undefined ? {} : req.args;
    if (typeof args !== "object" || args === null || Array.isArray(args))
        return { error: "exec args must be an object" };
    return { action: req.action, args, mode };
}

// Module-level trace state, shared across dispatch calls: the bounded buffer the observer fills, and the live subscription handle (null until `trace start` arms it). Both are created at import with no game access — createTraceBuffer is pure and the handle starts null — so importing protocol.ts stays game-free.
const TRACE_CAP = 1000;
const traceBuffer = createTraceBuffer<TraceEntry>(TRACE_CAP);
let traceSub: IDisposable | null = null;

// ── Live-game command bodies ──────────────────────────────────────────────
// The code between the `v8 ignore` markers below reads ambient globals (map/context/console/eval) and only ever runs inside OpenRCT2's QuickJS engine — never under Vitest's V8 — so it can't be unit-covered even in principle (integration is M2's job, driving the real game). That is the ONLY sanctioned reason to `v8 ignore`: unit-untestable-in-principle. Anything not game-coupled must be tested, not ignored — so a coverage drop always means "add a test", never "lower the floor".

/* v8 ignore start */
// Plugin-generic snapshot of a ride/shop/facility — deliberately minimal, always-present fields.
// Plugin-specific detail (e.g. a stall's shopItem) is fetched on demand via `eval` or added as a new command, rather than baked into this generic dump.
function summariseRide(ride: Ride): Reply {
    return {
        id: ride.id,
        name: ride.name,
        type: ride.type,
        classification: ride.classification,
        status: ride.status,
    };
}

function dumpRides(filter: Command): Reply {
    const wantType = typeof filter.type === "number" ? filter.type : undefined;
    const wantName =
        typeof filter.name === "string" ? filter.name.toLowerCase() : undefined;
    // verbose:true swaps the identity-only summary for the curated bundle (0007), so `dumpRides` can dump the useful fields of every (filtered) ride in one call, not just their names.
    const project = filter.verbose === true ? buildRideBundle : summariseRide;
    const rides = map.rides
        .filter((ride) => wantType === undefined || ride.type === wantType)
        .filter(
            (ride) =>
                wantName === undefined ||
                ride.name.toLowerCase().indexOf(wantName) !== -1,
        )
        .map(project);
    return { rides };
}
/* v8 ignore stop */

// `respond` is the out-of-band reply channel for deferred commands (exec): sync commands ignore it and return their Reply as today, so the return type stays plain `Reply` (DEFERRED is a frozen object assignable to it). Only exec, whose result lands on a later tick, uses `respond` and returns DEFERRED — the socket loop recognises DEFERRED and holds the reply open instead of writing it.
export function dispatch(req: Command, respond?: Responder): Reply {
    switch (req.cmd) {
        case "ping":
            /* v8 ignore start */
            return {
                ok: true,
                mode: context.mode,
                apiVersion: context.apiVersion,
            };
        /* v8 ignore stop */
        case "dumpRides":
            /* v8 ignore next */
            return dumpRides(req);
        case "getRide": {
            if (typeof req.id !== "number")
                return { error: "getRide needs a numeric id" };
            /* v8 ignore start */
            const ride = map.getRide(req.id);
            return ride ? summariseRide(ride) : { error: `no ride ${req.id}` };
            /* v8 ignore stop */
        }
        // The richer sibling of getRide: same numeric-id guard, but returns the curated bundle (colours, shop items, ratings) instead of the identity-only summary (0007).
        case "dumpRide": {
            if (typeof req.id !== "number")
                return { error: "dumpRide needs a numeric id" };
            /* v8 ignore start */
            const ride = map.getRide(req.id);
            return ride
                ? buildRideBundle(ride)
                : { error: `no ride ${req.id}` };
            /* v8 ignore stop */
        }
        // Buffered action-trace observer (pape-doc 0006): the leak-proof replacement for the eval-injected `globalThis.__trace` technique. `start` arms one server-side action.execute subscription that pushes each event (as a compact TraceEntry) into the bounded buffer; `drain` returns the buffered entries and clears them; `stop` disposes the subscription. Re-arming is idempotent — it resets the buffer and keeps the single subscription.
        case "trace": {
            // The start/stop branches (condition through closing brace) are game-coupled — they arm/dispose a live context.subscribe — so the whole `if` is v8-ignored; entering it needs a running game, and its brace never executes under Vitest.
            /* v8 ignore start */
            if (req.start === true) {
                traceBuffer.drain(); // reset on (re)arm
                traceSub ??= context.subscribe("action.execute", (e) =>
                    traceBuffer.push(traceEntryFrom(e)),
                );
                return { ok: true };
            }
            /* v8 ignore stop */
            // drain touches only the (pure) buffer, no game globals, so it stays unit-testable — and returns [] when nothing was traced.
            if (req.drain === true) return { entries: traceBuffer.drain() };
            /* v8 ignore start */
            if (req.stop === true) {
                traceSub?.dispose();
                traceSub = null;
                traceBuffer.drain();
                return { ok: true };
            }
            /* v8 ignore stop */
            return { error: "trace needs start|drain|stop" };
        }
        // Bake the live park to a .park file so the CLI `screenshot` subcommand can render it — the visual-verify loop (channel #2, pape-doc 0002). There is no plugin save-to-file *action* (0001), but the legacy console `save_park` command is reachable via console.executeLegacy, which is exactly the escape 0002 hypothesised.
        // executeLegacy returns void and may run on the next tick, so we reply optimistically; the file's actual arrival is confirmed out-of-band by the caller (the shot step reads it). The name is sanitised so it can't escape the save dir.
        /* v8 ignore start */
        case "save": {
            const safeName = safeParkName(req.name);
            console.executeLegacy(`save_park ${safeName}`);
            return { ok: true, name: safeName };
        }
        /* v8 ignore stop */
        // Dev-only escape hatch: evaluate an expression against live game state. Safe here ONLY because the listener is bound to 127.0.0.1 and this is a local developer tool driving your own game (live introspection is the whole point).
        // It runs inside OpenRCT2's QuickJS sandbox, not Node, and MUST NOT ship in a distributed/hosted build.
        case "eval": {
            if (typeof req.expr !== "string")
                return { error: "eval needs a string expr" };
            /* v8 ignore start */
            try {
                return { value: eval(req.expr) as unknown };
            } catch (error) {
                return { error: String(error) };
            }
            /* v8 ignore stop */
        }
        // Drive a game action and return its GameActionResult in ONE round-trip (pape-doc 0008) — the structured, safe-subset counterpart to eval-ing a context.executeAction. executeAction's callback fires on the NEXT game tick, so a synchronous reply would carry `undefined`; instead exec returns DEFERRED and the callback replies out-of-band via `respond`. `mode:"query"` runs queryAction (would-this-be-allowed, no commit) instead of executeAction. Reach for exec first; eval stays the escape hatch.
        case "exec": {
            const parsed = parseExecArgs(req);
            if ("error" in parsed) return parsed;
            if (respond === undefined)
                return { error: "exec needs a deferred transport" };
            // The game block is one contiguous v8-ignored unit (it reads context.* + returns DEFERRED, running only in QuickJS): makeDeferredResponder's call-site lives INSIDE it because invoking it in Node would fall through to the undefined context global; the function itself is unit-tested directly in deferred.test.ts. The ignore wraps through the case's closing brace (0006 learning): every path returns before it, so a brace left outside reads uncovered. The two guards above (parse error, missing transport) sit before ignore-start and stay covered.
            /* v8 ignore start */
            const settle = makeDeferredResponder(respond);
            const relay = (result: GameActionResult) => settle({ result });
            // Branch the call rather than hoisting the method to a variable: a `queryAction | executeAction` union collapses their overloads and loses the (action:string, args:object) signature.
            if (parsed.mode === "query")
                context.queryAction(parsed.action, parsed.args, relay);
            else context.executeAction(parsed.action, parsed.args, relay);
            return DEFERRED;
        }
        /* v8 ignore stop */
        default:
            return { error: `unknown cmd: ${req.cmd}` };
    }
}

// Parse one newline-framed line and dispatch it. Malformed input (bad JSON, missing/non-string `cmd`) returns an error reply rather than throwing, so the socket loop never dies on garbage.
export function handleLine(raw: string, respond?: Responder): Reply {
    let req: Command;
    try {
        req = JSON.parse(raw) as Command;
    } catch (error) {
        return { error: `bad json: ${String(error)}` };
    }
    if (typeof req.cmd !== "string") return { error: "missing cmd" };
    return dispatch(req, respond);
}
