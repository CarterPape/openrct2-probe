import { describe, expect, it } from "vitest";

import { feed } from "../bridge/src/framing";

// The frame-splitter is the classic place a TCP bridge breaks: chunk boundaries don't respect message boundaries. These drive feed() with adversarial boundaries a real socket would eventually produce.
describe("feed", () => {
    it("returns a single complete line and an empty remainder", () => {
        expect(feed("", '{"cmd":"ping"}\n')).toEqual({
            lines: ['{"cmd":"ping"}'],
            rest: "",
        });
    });

    it("splits multiple lines delivered in one chunk", () => {
        expect(feed("", "a\nb\nc\n")).toEqual({
            lines: ["a", "b", "c"],
            rest: "",
        });
    });

    it("carries an unterminated partial in rest, then reassembles it on the next feed", () => {
        const first = feed("", "a\nbc");
        expect(first).toEqual({ lines: ["a"], rest: "bc" });
        expect(feed(first.rest, "de\n")).toEqual({
            lines: ["bcde"],
            rest: "",
        });
    });

    it("drops empty and whitespace-only lines", () => {
        expect(feed("", "\n   \nx\n\t\n")).toEqual({ lines: ["x"], rest: "" });
    });

    it("returns no lines when the chunk has no newline", () => {
        expect(feed("", "partial")).toEqual({ lines: [], rest: "partial" });
    });

    it("trims CRLF and surrounding whitespace off each line", () => {
        expect(feed("", "  a  \r\n\tb\r\n")).toEqual({
            lines: ["a", "b"],
            rest: "",
        });
    });
});
