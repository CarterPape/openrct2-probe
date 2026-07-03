// probeClient.mjs — the reusable loopback round-trip behind both probe.mjs and the headless harness (channel #3).
// Extracted from probe.mjs so the one-shot CLI and harness/session.mjs share one socket client instead of each duplicating `net` glue (pape-doc 0003, M2). The pure payload-normalisation is unit-tested; sendCommand is dumb I/O, exercised live — same split as shot.mjs / shotArgs.mjs.

import net from "node:net";

// Defaults the CLI and harness share. The port mirrors bridge/src/pluginMeta.ts (PORT) — that's a plugin-side .ts the client can't import without a build, so the literal lives on both ends, as it already did in probe.mjs.
export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 35711;
export const DEFAULT_TIMEOUT_MS = 3000;

// Turn a CLI argument into a newline-framable command payload: a leading `{` is a full JSON command passed through as-is; anything else is a bare command name wrapped as {"cmd":<arg>}. Validates the result so a typo fails here, not silently in-game. PURE (this is the unit-tested seam).
export function normalizePayload(arg) {
    const trimmed = String(arg).trim();
    const payload = trimmed.startsWith("{")
        ? trimmed
        : JSON.stringify({ cmd: trimmed });
    JSON.parse(payload); // throws on malformed JSON; the caller surfaces it as a clean error
    return payload;
}

// Open one loopback connection, send one newline-framed command, resolve with the first complete reply line (verbatim, trailing newline stripped), then close. Rejects on connect error (e.g. ECONNREFUSED — the harness retries on that for readiness), timeout, or a connection that closes before any reply. Deliberately dumb: it returns the raw line, leaving JSON parsing to the caller.
export function sendCommand(payload, opts = {}) {
    const {
        host = DEFAULT_HOST,
        port = DEFAULT_PORT,
        timeoutMs = DEFAULT_TIMEOUT_MS,
    } = opts;
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host, port });
        socket.setEncoding("utf8");
        socket.setTimeout(timeoutMs);

        let buffer = "";
        let settled = false;
        // One reply per call: whichever event fires first wins, then we tear the socket down so nothing lingers.
        const settle = (fn, value) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            fn(value);
        };

        socket.on("connect", () => socket.write(payload + "\n"));
        socket.on("data", (chunk) => {
            buffer += chunk;
            const newline = buffer.indexOf("\n");
            if (newline !== -1) settle(resolve, buffer.slice(0, newline));
        });
        socket.on("timeout", () =>
            settle(
                reject,
                new Error(
                    `timed out after ${timeoutMs}ms waiting for ${host}:${port}`,
                ),
            ),
        );
        socket.on("error", (error) => settle(reject, error));
        socket.on("close", () =>
            settle(reject, new Error("connection closed with no reply")),
        );
    });
}
