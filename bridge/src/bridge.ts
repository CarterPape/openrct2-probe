// The probe bridge itself: open a loopback TCP listener and hand each newline-framed command to the protocol layer, writing back the JSON reply.
// Exported as the plugin `main` (runs once at startup — main() has full map/context access without needing ticks, per pape-doc 0001). The command logic lives in protocol.ts and the stream splitting in framing.ts, so this file is just socket wiring.
//
// Safety rules baked in (pape-doc 0001):
//   - NEVER context.captureImage() — it aborts a headless process. Screenshots go through the CLI `screenshot` subcommand on a saved file (a later milestone), never from here.
//   - Sockets are serviced every frame regardless of pause, so this answers on the live GUI game you are actually playing, not just a headless server.

import { feed } from "./framing";
import { HOST, PORT } from "./pluginMeta";
import { handleLine } from "./protocol";

export default function main(): void {
    const server = network.createListener();
    server.on("connection", (socket) => {
        // Carry the unterminated remainder across 'data' events; feed() returns only complete commands to answer.
        let buffer = "";
        socket.on("data", (data) => {
            const { lines, rest } = feed(buffer, String(data));
            buffer = rest;
            for (const line of lines) {
                socket.write(JSON.stringify(handleLine(line)) + "\n");
            }
        });
    });
    server.listen(PORT, HOST);
    console.log(`[probe-bridge] listening on ${HOST}:${PORT}`);
}
