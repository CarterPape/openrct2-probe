// shotArgs.mjs — the pure argument-resolution helpers shot.mjs used to inline, extracted so they can be unit-tested without spawning OpenRCT2 (pape-doc 0004).
// shot.mjs stays a dumb runnable script (its spawnSync/fs glue is untested by design); the logic worth pinning — zoom validation and park/out path resolution — lives here.

import { isAbsolute, join, resolve } from "node:path";

// Validate and normalise the giant-screenshot zoom. Rotation is hardcoded 0 elsewhere (the giant path has a rotation offset bug for 1–3, per pape-doc 0001), so zoom is the only visual knob. Defaults to "1"; throws on anything but a non-negative integer.
export function validateZoom(zoomArg) {
    const zoom = zoomArg ?? "1";
    if (!/^\d+$/.test(zoom))
        throw new Error(`zoom must be a non-negative integer, got "${zoom}"`);
    return zoom;
}

// Resolve the park argument: a bare name resolves against <OPENRCT2_PATH>/save/ (where the bridge `save` command writes), an absolute path is used as-is.
export function resolvePark(park, saveDir) {
    return isAbsolute(park) ? park : join(saveDir, park);
}

// Resolve the output image path: an absolute path is used as-is, a relative one resolves against the caller's cwd.
export function resolveOut(out, cwd) {
    return isAbsolute(out) ? out : resolve(cwd, out);
}
