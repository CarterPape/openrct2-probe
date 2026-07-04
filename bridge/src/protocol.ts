// The bridge's command layer: parse a line, dispatch it, return a JSON-serialisable reply. Extracted from bridge.ts so the framing, sanitization, and error-path branches are testable without a live socket (pape-doc 0004).
// The command bodies that read live game state (dumpRides/getRide/save/eval) still reference ambient globals (map/context/console/eval), but only when *called* — importing this module is side-effect-free, so tests can drive the pure branches with no game running.

// A command is `{ cmd: string, ...args }`; a reply is any JSON-serialisable object. Both directions are newline-delimited over the raw TCP stream (see framing.ts).
export interface Command {
    cmd: string;
    [key: string]: unknown;
}

export type Reply = Record<string, unknown>;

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

export function dispatch(req: Command): Reply {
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
        default:
            return { error: `unknown cmd: ${req.cmd}` };
    }
}

// Parse one newline-framed line and dispatch it. Malformed input (bad JSON, missing/non-string `cmd`) returns an error reply rather than throwing, so the socket loop never dies on garbage.
export function handleLine(raw: string): Reply {
    let req: Command;
    try {
        req = JSON.parse(raw) as Command;
    } catch (error) {
        return { error: `bad json: ${String(error)}` };
    }
    if (typeof req.cmd !== "string") return { error: "missing cmd" };
    return dispatch(req);
}
