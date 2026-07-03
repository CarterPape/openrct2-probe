import { describe, expect, it } from "vitest";

import { dispatch, handleLine, safeParkName } from "../bridge/src/protocol";

// Only the pure branches are exercised here: safeParkName, handleLine's parse/validation, and dispatch's argument-guard + unknown-cmd paths. The command bodies that read live game state (ping/dumpRides/save/valid getRide/valid eval) touch ambient globals and belong to integration testing (≈ M2), per pape-doc 0004.

describe("safeParkName", () => {
    it("neutralises path traversal and spaces (the save-command contract)", () => {
        expect(safeParkName("../../etc/pwn ed")).toBe(".._.._etc_pwn_ed");
    });

    it("preserves the allowed character set [A-Za-z0-9._-]", () => {
        expect(safeParkName("My_Park.v2-final")).toBe("My_Park.v2-final");
    });

    it("falls back to probe-shot for empty, missing, or non-string names", () => {
        expect(safeParkName("")).toBe("probe-shot");
        expect(safeParkName(undefined)).toBe("probe-shot");
        expect(safeParkName(42)).toBe("probe-shot");
    });
});

describe("handleLine", () => {
    it("reports bad JSON without throwing", () => {
        const reply = handleLine("not json");
        expect(reply.error).toMatch(/^bad json:/);
    });

    it("rejects a parsed object with no string cmd", () => {
        expect(handleLine('{"foo":1}')).toEqual({ error: "missing cmd" });
        expect(handleLine('{"cmd":123}')).toEqual({ error: "missing cmd" });
    });

    it("delegates a well-formed line to dispatch", () => {
        expect(handleLine('{"cmd":"bogus"}')).toEqual({
            error: "unknown cmd: bogus",
        });
    });
});

describe("dispatch", () => {
    it("reports an unknown command", () => {
        expect(dispatch({ cmd: "bogus" })).toEqual({
            error: "unknown cmd: bogus",
        });
    });

    it("guards getRide against a non-numeric id", () => {
        expect(dispatch({ cmd: "getRide" })).toEqual({
            error: "getRide needs a numeric id",
        });
        expect(dispatch({ cmd: "getRide", id: "3" })).toEqual({
            error: "getRide needs a numeric id",
        });
    });

    it("guards eval against a non-string expr", () => {
        expect(dispatch({ cmd: "eval" })).toEqual({
            error: "eval needs a string expr",
        });
        expect(dispatch({ cmd: "eval", expr: 123 })).toEqual({
            error: "eval needs a string expr",
        });
    });
});
