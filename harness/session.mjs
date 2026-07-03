// session.mjs — the headless one-shot harness lifecycle primitive (channel #3, pape-doc 0002/0003 M2).
// Boots OpenRCT2 headless on a park, waits until the bridge answers, runs a scripted command sequence over the socket, then guarantees the process is reaped. No new plugin: it drives the already-built bridge (M0 proved the bridge answers under `host --headless`), so this is pure Node orchestration — deterministic, human-free, CI-able. The command primitives already live in probeClient.mjs; this file owns only boot → readiness → teardown.
//
// Safety: NEVER captureImage (it aborts a headless process — pape-doc 0001). Visuals come from client/shot.mjs against the *saved* file after teardown, never from here.
// This module is game-coupled (needs the real binary + park), so it sits outside the unit-coverage floor; the live M2 run exercises it (pape-doc 0004: integration ≈ M2).

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { getPath } from "../client/localConfig.mjs";
import {
    DEFAULT_HOST,
    DEFAULT_PORT,
    DEFAULT_TIMEOUT_MS,
    normalizePayload,
    sendCommand,
} from "../client/probeClient.mjs";
import { resolvePark } from "../client/shotArgs.mjs";

const DEFAULT_READY_TIMEOUT_MS = 20_000; // headless boot + park + plugin load; M0 came up well under this
const POLL_INTERVAL_MS = 250; // gap between readiness pings
const READY_PING_TIMEOUT_MS = 1000; // per-ping socket timeout while polling
const KILL_GRACE_MS = 2000; // SIGTERM → SIGKILL escalation window

// Poll `ping` over the socket until the bridge replies {ok:true}, the deadline passes, or the child dies. Returns the ping reply on success, null otherwise. Robust to log-format changes (unlike scraping stdout for the "listening" line) and distinguishes "never came up" from "up, run commands".
async function waitForReady({ host, port, deadline, hasExited }) {
    while (Date.now() < deadline && !hasExited()) {
        try {
            const line = await sendCommand(normalizePayload("ping"), {
                host,
                port,
                timeoutMs: READY_PING_TIMEOUT_MS,
            });
            const reply = JSON.parse(line);
            if (reply.ok) return reply;
        } catch {
            // Not listening yet (ECONNREFUSED) or still starting — wait and retry.
        }
        await sleep(POLL_INTERVAL_MS);
    }
    return null;
}

// Guaranteed teardown: SIGTERM, then SIGKILL if it doesn't exit within the grace window. Always awaits the actual exit so the caller never leaves an orphaned headless process. No-op if the child already died on its own.
async function teardown(child) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    const escalated = await Promise.race([
        exited.then(() => false),
        new Promise((resolve) => {
            const timer = setTimeout(() => resolve(true), KILL_GRACE_MS);
            timer.unref(); // don't let the escalation timer hold the event loop open
        }),
    ]);
    if (escalated) {
        child.kill("SIGKILL"); // uncatchable; the process will exit and reap
        await exited;
    }
}

// Boot the game headless on `park`, wait for the bridge, run each command in `commands` (bare name or JSON, same grammar as probe.mjs), and tear the process down. Resolves with { ready, replies, exitInfo, stdout, stderr }; `ready:false` means the bridge never answered within readyTimeoutMs (stderr carries the game's own diagnostics). Rejects only on config/path errors or a transport failure mid-sequence (e.g. the bridge died) — teardown still runs either way.
export async function runHeadlessSession({
    park,
    commands = [],
    readyTimeoutMs = DEFAULT_READY_TIMEOUT_MS,
    commandTimeoutMs = DEFAULT_TIMEOUT_MS,
    host = DEFAULT_HOST,
    port = DEFAULT_PORT,
} = {}) {
    const bin = getPath("OPENRCT2_BIN");
    const parkAbs = resolvePark(park, join(getPath("OPENRCT2_PATH"), "save"));
    if (!existsSync(bin))
        throw new Error(`OpenRCT2 binary not found at ${bin}`);
    if (!existsSync(parkAbs)) throw new Error(`park not found: ${parkAbs}`);

    // Launch the Mach-O binary directly (not `open -a`, which detaches stdout — pape-doc 0001) with stdout/stderr piped for diagnostics.
    const child = spawn(bin, ["host", parkAbs, "--headless"], {
        stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));

    let exitInfo = null;
    child.once("exit", (code, signal) => (exitInfo = { code, signal }));

    let result;
    try {
        const ready = await waitForReady({
            host,
            port,
            deadline: Date.now() + readyTimeoutMs,
            hasExited: () => exitInfo !== null,
        });
        if (!ready) {
            result = { ready: false, replies: [] };
        } else {
            const replies = [];
            for (const command of commands) {
                const line = await sendCommand(normalizePayload(command), {
                    host,
                    port,
                    timeoutMs: commandTimeoutMs,
                });
                replies.push(JSON.parse(line));
            }
            result = { ready: true, replies };
        }
    } finally {
        await teardown(child);
    }

    return { ...result, exitInfo, stdout, stderr };
}
