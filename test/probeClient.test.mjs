import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { normalizePayload, sendCommand } from "../client/probeClient.mjs";

// normalizePayload is the pure seam extracted from probe.mjs (pape-doc 0003 M2). sendCommand is the loopback socket round-trip — NOT game-coupled (it talks to any TCP endpoint), so it's tested here against a throwaway local server rather than v8-ignored. That keeps probeClient.mjs fully in the coverage floor.

describe("normalizePayload", () => {
    it("wraps a bare command name as a {cmd} object", () => {
        expect(normalizePayload("ping")).toBe('{"cmd":"ping"}');
    });

    it("passes full JSON through as-is, trimmed", () => {
        expect(normalizePayload('  {"cmd":"dumpRides","type":32}  ')).toBe(
            '{"cmd":"dumpRides","type":32}',
        );
    });

    it("trims surrounding whitespace around a bare name", () => {
        expect(normalizePayload("  ping  ")).toBe('{"cmd":"ping"}');
    });

    it("throws on malformed JSON", () => {
        expect(() => normalizePayload("{not json")).toThrow();
    });
});

describe("sendCommand", () => {
    const servers = [];

    // Spin up a loopback server on an ephemeral port; each test's server is torn down afterwards.
    async function startServer(onConnection) {
        const server = net.createServer(onConnection);
        servers.push(server);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        return server.address().port;
    }

    afterEach(() => {
        for (const server of servers.splice(0)) server.close();
    });

    it("sends a newline-framed command and resolves with the first reply line", async () => {
        const port = await startServer((socket) =>
            socket.on("data", () => socket.write('{"ok":true}\n')),
        );
        const reply = await sendCommand('{"cmd":"ping"}', {
            host: "127.0.0.1",
            port,
        });
        expect(reply).toBe('{"ok":true}');
    });

    it("waits for a complete line split across chunks", async () => {
        const port = await startServer((socket) =>
            socket.on("data", () => {
                socket.write('{"ok"');
                setTimeout(() => socket.write(":true}\n"), 20);
            }),
        );
        const reply = await sendCommand('{"cmd":"ping"}', {
            host: "127.0.0.1",
            port,
        });
        expect(reply).toBe('{"ok":true}');
    });

    it("rejects when nothing is listening", async () => {
        // Bind then immediately release a port so the connect is deterministically refused.
        const server = net.createServer();
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        const { port } = server.address();
        await new Promise((resolve) => server.close(resolve));
        await expect(
            sendCommand('{"cmd":"ping"}', {
                host: "127.0.0.1",
                port,
                timeoutMs: 500,
            }),
        ).rejects.toThrow();
    });

    it("rejects when the server closes before replying", async () => {
        const port = await startServer((socket) => socket.end());
        await expect(
            sendCommand('{"cmd":"ping"}', { host: "127.0.0.1", port }),
        ).rejects.toThrow("connection closed with no reply");
    });

    it("rejects on timeout when the server never replies", async () => {
        const port = await startServer(() => {
            /* accept the connection but never write back */
        });
        await expect(
            sendCommand('{"cmd":"ping"}', {
                host: "127.0.0.1",
                port,
                timeoutMs: 200,
            }),
        ).rejects.toThrow(/timed out/);
    });
});
