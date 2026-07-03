// build.mjs — esbuild build for the openrct2-probe bridge plugin.
// Mirrors openrct2-colors-manager's minimal two-dep stack (esbuild + tsc --noEmit).
// Only the bridge plugin is built here; the CLI client (client/probe.mjs) is plain Node with no build step, and the headless harness (later milestone) is likewise unbuilt.

import esbuild from "esbuild";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const MOD_NAME = "openrct2-probe-bridge";

const dev = process.argv.includes("--dev");
const watch = process.argv.includes("--watch");

const outFile = join("dist", dev ? `${MOD_NAME}_dev.js` : `${MOD_NAME}.js`);

function openrct2PluginDir() {
    if (process.env.OPENRCT2_PATH)
        return join(process.env.OPENRCT2_PATH, "plugin");
    if (existsSync("config/local-dev.json")) {
        const { OPENRCT2_PATH } = JSON.parse(
            readFileSync("config/local-dev.json", "utf8"),
        );
        if (OPENRCT2_PATH) return join(OPENRCT2_PATH, "plugin");
    }
    throw new Error(
        "Dev build needs OPENRCT2_PATH (env var or config/local-dev.json) to know where to copy the plugin.",
    );
}

const copyToGamePlugin = {
    name: "copy-to-openrct2",
    setup(build) {
        const dest = join(openrct2PluginDir(), `${MOD_NAME}_dev.js`);
        build.onEnd((result) => {
            if (result.errors.length) return;
            mkdirSync(dirname(dest), { recursive: true });
            copyFileSync(outFile, dest);
            console.log(`📦 copied → ${dest}`);
        });
    },
};

/** @type {import('esbuild').BuildOptions} */
const options = {
    entryPoints: ["bridge/src/index.ts"],
    outfile: outFile,
    bundle: true,
    format: dev ? "cjs" : "iife",
    target: "es2018",
    logLevel: "info",
    plugins: dev ? [copyToGamePlugin] : [],
};

if (watch) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
    console.log(`👀 watching ${dev ? "dev (cjs)" : "prod (iife)"}…`);
} else {
    await esbuild.build(options);
}
