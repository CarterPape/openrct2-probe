// localConfig.mjs — resolve a per-machine path for the CLI tools Claude drives.
// Two machine-specific paths live outside git (config/local*.json is gitignored): OPENRCT2_PATH (the user *data* dir, holding save/ and plugin/) and OPENRCT2_BIN (the OpenRCT2 binary the screenshot subcommand runs). An env var of the same name always wins so a one-off run can override without editing the file.
//
// This mirrors the env-or-config lookup already in build.mjs; shot.mjs and the future headless harness (channel #3) share it so the pattern lives in one place.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Resolve config/local-dev.json relative to this file, not the caller's cwd, so the tools work no matter where they're invoked from.
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const configPath = join(repoRoot, "config", "local-dev.json");

// Read the machine config, or `{}` if it's absent. `path` is injectable so tests can point it at a fixture instead of the real (gitignored) file; production callers use the module-relative default.
export function readConfig(path = configPath) {
    if (!existsSync(path)) return {};
    try {
        return JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
        throw new Error(
            `localConfig: ${path} is not valid JSON: ${String(error)}`,
        );
    }
}

// Return the value for `key`, preferring an env var over config/local-dev.json. Throws with a pointed message if neither supplies it — the CLI tools surface that as a clean non-zero exit.
export function getPath(key) {
    const value = process.env[key] ?? readConfig()[key];
    if (!value)
        throw new Error(
            `${key} is not set — add it to config/local-dev.json or export it as an env var.`,
        );
    return value;
}
