#!/usr/bin/env node
// run.mjs — the dumb CLI Claude drives to run a scripted headless session (channel #3, pape-doc 0003 M2).
// Boots OpenRCT2 headless on a park, runs each command over the bridge, prints the JSON reply array, tears the process down, exits. Sibling to probe.mjs (live game) and shot.mjs (screenshot); the lifecycle logic lives in harness/session.mjs, so this file is just argv + output glue.
//
// Usage:
//   node harness/run.mjs <park> [<cmd> ...]
//     <park>   saved park; a bare name resolves against <OPENRCT2_PATH>/save/, an absolute path is used as-is
//     <cmd>    bare command name (ping) or full JSON ('{"cmd":"dumpRides","type":32}'), same grammar as probe.mjs
//
// Prints a JSON array of replies (one per command) on success; exits non-zero if the bridge never came up or a command's transport failed. A bridge {error:…} reply is a valid answer, not a failure. Paths come from config/local-dev.json or env (OPENRCT2_BIN, OPENRCT2_PATH).

import { runHeadlessSession } from "./session.mjs";

function die(message) {
    process.stderr.write(`run: ${message}\n`);
    process.exit(1);
}

const [park, ...commands] = process.argv.slice(2);
if (!park) die("usage: run.mjs <park> [<cmd> ...]");

let session;
try {
    session = await runHeadlessSession({ park, commands });
} catch (error) {
    die(String(error.message ?? error));
}

if (!session.ready) {
    // The bridge never answered — surface the game's own stderr so the caller can see why it failed to boot.
    if (session.stderr) process.stderr.write(session.stderr);
    die("bridge never became ready within the readiness timeout");
}

process.stdout.write(JSON.stringify(session.replies, null, 2) + "\n");
