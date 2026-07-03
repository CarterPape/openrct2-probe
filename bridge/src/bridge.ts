// The probe bridge itself: open a loopback TCP listener and answer plugin-generic introspection commands as newline-framed JSON.
// Exported as the plugin `main` (runs once at startup — main() has full map/context access without needing ticks, per pape-doc 0001).
//
// Safety rules baked in (pape-doc 0001):
//   - NEVER context.captureImage() — it aborts a headless process. Screenshots go through the CLI `screenshot` subcommand on a saved file (a later milestone), never from here.
//   - Sockets are serviced every frame regardless of pause, so this answers on the live GUI game you are actually playing, not just a headless server.

import { HOST, PORT } from "./pluginMeta";

// A command is `{ cmd: string, ...args }`; a reply is any JSON-serialisable object. Both directions are newline-delimited over the raw TCP stream (TCP has no message boundaries of its own).
interface Command {
    cmd: string;
    [key: string]: unknown;
}

type Reply = Record<string, unknown>;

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
    const rides = map.rides
        .filter((ride) => wantType === undefined || ride.type === wantType)
        .filter(
            (ride) =>
                wantName === undefined ||
                ride.name.toLowerCase().indexOf(wantName) !== -1,
        )
        .map(summariseRide);
    return { rides };
}

function dispatch(req: Command): Reply {
    switch (req.cmd) {
        case "ping":
            return {
                ok: true,
                mode: context.mode,
                apiVersion: context.apiVersion,
            };
        case "dumpRides":
            return dumpRides(req);
        case "getRide": {
            if (typeof req.id !== "number")
                return { error: "getRide needs a numeric id" };
            const ride = map.getRide(req.id);
            return ride ? summariseRide(ride) : { error: `no ride ${req.id}` };
        }
        // Bake the live park to a .park file so the CLI `screenshot` subcommand can render it — the visual-verify loop (channel #2, pape-doc 0002). There is no plugin save-to-file *action* (0001), but the legacy console `save_park` command is reachable via console.executeLegacy, which is exactly the escape 0002 hypothesised.
        // executeLegacy returns void and may run on the next tick, so we reply optimistically; the file's actual arrival is confirmed out-of-band by the caller (the shot step reads it). The name is sanitised so it can't escape the save dir.
        case "save": {
            const requested =
                typeof req.name === "string" && req.name.length > 0
                    ? req.name
                    : "probe-shot";
            const safeName = requested.replace(/[^A-Za-z0-9._-]/g, "_");
            console.executeLegacy(`save_park ${safeName}`);
            return { ok: true, name: safeName };
        }
        // Dev-only escape hatch: evaluate an expression against live game state. Safe here ONLY because the listener is bound to 127.0.0.1 and this is a local developer tool driving your own game (live introspection is the whole point).
        // It runs inside OpenRCT2's QuickJS sandbox, not Node, and MUST NOT ship in a distributed/hosted build.
        case "eval": {
            if (typeof req.expr !== "string")
                return { error: "eval needs a string expr" };
            try {
                return { value: eval(req.expr) as unknown };
            } catch (error) {
                return { error: String(error) };
            }
        }
        default:
            return { error: `unknown cmd: ${req.cmd}` };
    }
}

function handleLine(raw: string): Reply {
    let req: Command;
    try {
        req = JSON.parse(raw) as Command;
    } catch (error) {
        return { error: `bad json: ${String(error)}` };
    }
    if (typeof req.cmd !== "string") return { error: "missing cmd" };
    return dispatch(req);
}

export default function main(): void {
    const server = network.createListener();
    server.on("connection", (socket) => {
        // TCP is a byte stream, so one 'data' event may carry a partial line or several lines. Buffer per connection and only act on complete newline-terminated commands.
        let buffer = "";
        socket.on("data", (data) => {
            buffer += data;
            let newline = buffer.indexOf("\n");
            while (newline !== -1) {
                const line = buffer.slice(0, newline).trim();
                buffer = buffer.slice(newline + 1);
                if (line.length > 0) {
                    socket.write(JSON.stringify(handleLine(line)) + "\n");
                }
                newline = buffer.indexOf("\n");
            }
        });
    });
    server.listen(PORT, HOST);
    console.log(`[probe-bridge] listening on ${HOST}:${PORT}`);
}
