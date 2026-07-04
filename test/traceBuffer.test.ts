import { describe, expect, it } from "vitest";

import { createTraceBuffer } from "../bridge/src/traceBuffer";

// The bounded FIFO behind the `trace` command (pape-doc 0006). Pure Node logic — push/drain/cap/size — so it's fully covered here, while the live context.subscribe that feeds it is exercised by the harness, not this suite.

describe("createTraceBuffer", () => {
    it("drains the pushed entries in order and empties itself", () => {
        const buffer = createTraceBuffer<number>(10);
        buffer.push(1);
        buffer.push(2);
        buffer.push(3);
        expect(buffer.size).toBe(3);
        expect(buffer.drain()).toEqual([1, 2, 3]);
        expect(buffer.size).toBe(0);
    });

    it("drops the oldest entry when over capacity", () => {
        const buffer = createTraceBuffer<string>(2);
        buffer.push("a");
        buffer.push("b");
        buffer.push("c"); // "a" falls off
        expect(buffer.size).toBe(2);
        expect(buffer.drain()).toEqual(["b", "c"]);
    });

    it("returns an empty array when drained with nothing buffered", () => {
        expect(createTraceBuffer<number>(5).drain()).toEqual([]);
    });
});
