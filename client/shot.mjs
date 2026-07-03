#!/usr/bin/env node
// shot.mjs — the dumb CLI Claude drives to turn a saved .park into a PNG it can Read.
// Channel #2 (pape-doc 0002): the CLI `screenshot` subcommand renders *saved* state to an image in a separate process. This is the safe way to get visuals — NEVER context.captureImage(), which aborts a headless process (0001). Bake live state to a file first with the bridge `save` command, then point this at it.
//
// Usage:
//   node client/shot.mjs <park> <out.png> [zoom]
//     <park>    saved park; a bare name resolves against <OPENRCT2_PATH>/save/, an absolute path is used as-is
//     <out.png> output image; a relative path resolves against cwd
//     [zoom]    giant-screenshot zoom (default 1; 0 is full detail but huge on a big park)
//
// Paths come from config/local-dev.json or env (OPENRCT2_BIN, OPENRCT2_PATH) — see client/localConfig.mjs.

import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { getPath } from "./localConfig.mjs";
import { resolveOut, resolvePark, validateZoom } from "./shotArgs.mjs";

function die(message) {
    process.stderr.write(`shot: ${message}\n`);
    process.exit(1);
}

const [park, out, zoomArg] = process.argv.slice(2);
if (!park || !out) die("usage: shot.mjs <park> <out.png> [zoom]");

// Zoom validation and path resolution live in shotArgs.mjs (pure + tested); getPath throws when a machine path is unset. Any of these throwing is a clean usage/config error, so surface it as a non-zero exit.
let zoom;
let bin;
let saveDir;
try {
    zoom = validateZoom(zoomArg);
    bin = getPath("OPENRCT2_BIN");
    saveDir = join(getPath("OPENRCT2_PATH"), "save");
} catch (error) {
    die(String(error.message ?? error));
}

const parkAbs = resolvePark(park, saveDir);
const outAbs = resolveOut(out, process.cwd());

if (!existsSync(bin)) die(`OpenRCT2 binary not found at ${bin}`);
if (!existsSync(parkAbs)) die(`park not found: ${parkAbs}`);

// giant = whole-map screenshot; the trailing 0 is rotation. Inherit stderr so the game's own diagnostics reach the caller on failure.
const result = spawnSync(
    bin,
    ["screenshot", parkAbs, outAbs, "giant", zoom, "0"],
    { stdio: ["ignore", "ignore", "inherit"] },
);

if (result.error) die(String(result.error.message ?? result.error));
if (result.status !== 0)
    die(
        `screenshot subcommand exited ${result.status ?? `via signal ${result.signal}`}`,
    );
if (!existsSync(outAbs) || statSync(outAbs).size === 0)
    die(`subcommand reported success but no image landed at ${outAbs}`);

// One job done: print the path Claude should Read.
process.stdout.write(outAbs + "\n");
