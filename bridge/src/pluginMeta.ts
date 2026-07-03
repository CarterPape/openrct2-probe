// Static identity + wire config for the probe bridge, kept in one place so index.ts (registerPlugin) and bridge.ts (the listener) agree without duplicating literals.

export const MOD_NAME = "openrct2-probe-bridge";
export const MOD_AUTHOR = "Carter Pape";

// Localhost TCP port the bridge listens on and the CLI client (client/probe.mjs) dials. Arbitrary high port, unlikely to collide; change here and it changes on both ends.
export const PORT = 35711;

// Bound to loopback only. The bridge exposes an `eval` escape hatch, so it must never be reachable off-machine — see the note in bridge.ts.
export const HOST = "127.0.0.1";
