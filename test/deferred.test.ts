import { describe, expect, it, vi } from "vitest";

import { DEFERRED, makeDeferredResponder } from "../bridge/src/deferred";

// The deferred-reply transport primitive behind `exec` (pape-doc 0008). Pure Node logic — the one-shot guard and the sentinel — so it's fully covered here, while the game callback that actually calls the responder is exercised live by the harness, not this suite.

describe("makeDeferredResponder", () => {
    it("forwards the first reply to the wrapped responder", () => {
        const respond = vi.fn();
        makeDeferredResponder(respond)({ result: { ride: 3 } });
        expect(respond).toHaveBeenCalledTimes(1);
        expect(respond).toHaveBeenCalledWith({ result: { ride: 3 } });
    });

    it("is one-shot: a second call is a no-op (first reply wins)", () => {
        const respond = vi.fn();
        const settle = makeDeferredResponder<{ n: number }>(respond);
        settle({ n: 1 });
        settle({ n: 2 });
        expect(respond).toHaveBeenCalledTimes(1);
        expect(respond).toHaveBeenCalledWith({ n: 1 });
    });
});

describe("DEFERRED", () => {
    it("is a frozen sentinel distinguished by identity", () => {
        expect(Object.isFrozen(DEFERRED)).toBe(true);
        expect(DEFERRED).toBe(DEFERRED);
        expect(DEFERRED).not.toEqual({ deferred: false });
    });
});
