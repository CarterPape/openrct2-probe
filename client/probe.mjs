#!/usr/bin/env node
// probe.mjs — the dumb CLI Claude drives to talk to the in-game bridge plugin.
// Deliberately minimal: open one loopback TCP connection, send one newline-framed command, print the one-line JSON reply, exit. Zero dependencies. All the intelligence lives in how commands are composed, not here.
//
// Usage:
//   node client/probe.mjs ping                     # bare command name → {"cmd":"ping"}
//   node client/probe.mjs '{"cmd":"dumpRides"}'    # raw JSON passed through as-is
//   node client/probe.mjs '{"cmd":"dumpRides","type":32}'
//   node client/probe.mjs '{"cmd":"eval","expr":"map.rides.length"}'
//
// Overrides: PROBE_HOST / PROBE_PORT env vars (default 127.0.0.1:35711).

import net from "node:net";

const HOST = process.env.PROBE_HOST ?? "127.0.0.1";
const PORT = Number(process.env.PROBE_PORT ?? 35711);
const TIMEOUT_MS = 3000;

function die(message) {
    process.stderr.write(`probe: ${message}\n`);
    process.exit(1);
}

const arg = process.argv[2];
if (!arg) die("usage: probe.mjs <command-name | json>");

// A leading `{` means the caller handed us a full JSON command; anything else is a bare command name we wrap. Validate JSON early so a typo fails here, not silently in-game.
const payload = arg.trim().startsWith("{")
    ? arg.trim()
    : JSON.stringify({ cmd: arg });
try {
    JSON.parse(payload);
} catch (error) {
    die(`not valid JSON: ${String(error)}`);
}

const socket = net.createConnection({ host: HOST, port: PORT });
socket.setEncoding("utf8");
socket.setTimeout(TIMEOUT_MS);

let buffer = "";

socket.on("connect", () => {
    socket.write(payload + "\n");
});

socket.on("data", (chunk) => {
    buffer += chunk;
    const newline = buffer.indexOf("\n");
    if (newline !== -1) {
        // One command, one reply: print the first complete line and we're done.
        process.stdout.write(buffer.slice(0, newline) + "\n");
        socket.end();
        process.exit(0);
    }
});

socket.on("timeout", () =>
    die(`timed out after ${TIMEOUT_MS}ms waiting for ${HOST}:${PORT}`),
);
socket.on("error", (error) => die(String(error.message ?? error)));
socket.on("close", () => {
    if (buffer.length === 0) die("connection closed with no reply");
});
