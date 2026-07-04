// The probe bridge itself: open a loopback TCP listener and hand each newline-framed command to the protocol layer, writing back the JSON reply.
// Exported as the plugin `main` (runs once at startup — main() has full map/context access without needing ticks, per pape-doc 0001). The command logic lives in protocol.ts and the stream splitting in framing.ts, so this file is just socket wiring.
//
// Safety rules baked in (pape-doc 0001):
//   - NEVER context.captureImage() — it aborts a headless process. Screenshots go through the CLI `screenshot` subcommand on a saved file (a later milestone), never from here.
//   - Sockets are serviced every frame regardless of pause, so this answers on the live GUI game you are actually playing, not just a headless server.

import { DEFERRED } from "./deferred";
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
                // `respond` is the deferred-reply channel (pape-doc 0008): a command whose result lands on a later game tick (exec) returns DEFERRED and calls `respond` from its callback; everything else returns its reply and we write it immediately. Each shipped client sends one command per connection (probeClient.sendCommand resolves on the first reply then closes), so a deferred reply can't be reordered ahead of a later sync one.
                const respond = (reply: unknown) =>
                    socket.write(JSON.stringify(reply) + "\n");
                const reply = handleLine(line, respond);
                if (reply !== DEFERRED) respond(reply);
            }
        });
    });
    server.listen(PORT, HOST);
    console.log(`[probe-bridge] listening on ${HOST}:${PORT}`);
}
