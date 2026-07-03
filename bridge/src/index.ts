import main from "./bridge";
import { MOD_AUTHOR, MOD_NAME } from "./pluginMeta";

registerPlugin({
    name: MOD_NAME,
    version: "0.1.0",
    authors: [MOD_AUTHOR],
    // `intransient` so the listener survives park loads and the title screen — maximum uptime for a dev probe (pape-doc 0002).
    type: "intransient",
    licence: "GPL-3.0",
    // Matches the v0.5.2 test binary (plugin API 114). The bundled lib/openrct2.d.ts tracks `develop` as a typecheck canary, so this number, not the d.ts, is what the running game gates on.
    targetApiVersion: 114,
    main,
});
