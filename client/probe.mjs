#!/usr/bin/env node
// probe.mjs — the dumb CLI Claude drives to talk to the in-game bridge plugin.
// One loopback command in, one JSON reply line out, exit. Zero dependencies. The socket round-trip and payload normalisation live in client/probeClient.mjs so the headless harness (channel #3) shares them (pape-doc 0003, M2); this file is just CLI glue.
//
// Usage:
//   node client/probe.mjs ping                     # bare command name → {"cmd":"ping"}
//   node client/probe.mjs '{"cmd":"dumpRides"}'    # raw JSON passed through as-is
//   node client/probe.mjs '{"cmd":"dumpRides","type":32}'
//   node client/probe.mjs '{"cmd":"eval","expr":"map.rides.length"}'
//
// Overrides: PROBE_HOST / PROBE_PORT env vars (default 127.0.0.1:35711).

import {
    DEFAULT_HOST,
    DEFAULT_PORT,
    normalizePayload,
    sendCommand,
} from "./probeClient.mjs";

function die(message) {
    process.stderr.write(`probe: ${message}\n`);
    process.exit(1);
}

const arg = process.argv[2];
if (!arg) die("usage: probe.mjs <command-name | json>");

// Normalise + validate the outgoing command up front so a typo fails here, not silently in-game.
let payload;
try {
    payload = normalizePayload(arg);
} catch (error) {
    die(`not valid JSON: ${String(error)}`);
}

const host = process.env.PROBE_HOST ?? DEFAULT_HOST;
const port = Number(process.env.PROBE_PORT ?? DEFAULT_PORT);

// One command, one reply: print the line the bridge sent back and exit.
try {
    const reply = await sendCommand(payload, { host, port });
    process.stdout.write(reply + "\n");
} catch (error) {
    die(String(error.message ?? error));
}
