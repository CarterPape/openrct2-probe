import { defineConfig } from "vitest/config";

// Vitest runs the pure-logic unit suite (pape-doc 0004). It transforms TS with esbuild — the same engine build.mjs ships the plugin through — so tests exercise the code the way it's bundled, in Node (the game's QuickJS runtime is out of scope here; that's integration ≈ M2).
export default defineConfig({
    test: {
        environment: "node",
        include: ["test/**/*.test.{ts,mjs}"],
        coverage: {
            provider: "v8",
            // Scope coverage to the pure targets this suite is responsible for; the deliberately-dumb I/O glue (probe.mjs, shot.mjs, bridge.ts wiring) is verified end-to-end, not here, so it shouldn't drag the number.
            include: [
                "bridge/src/framing.ts",
                "bridge/src/protocol.ts",
                "client/shotArgs.mjs",
                "client/localConfig.mjs",
            ],
            // Hard floor at 100 (lines) — the manual "coverage never decreases" guard, since the Python wrap-up ratchet doesn't apply to JS/TS. The denominator is deliberately all-coverable: the only code excluded is protocol.ts's live-game command bodies, marked `/* v8 ignore */` because they run in OpenRCT2's QuickJS engine, never under Vitest's V8 (integration is M2's job — and M2's live execution can't feed this number anyway). So a drop below 100 ALWAYS means a pure line went untested: the fix is to add a test, never to lower this floor. New game-coupled code may be `v8 ignore`d with cause; anything else must be covered.
            thresholds: { lines: 100 },
        },
    },
});
