import { isAbsolute, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { resolveOut, resolvePark, validateZoom } from "../client/shotArgs.mjs";

describe("validateZoom", () => {
    it("defaults to 1 when no zoom is given", () => {
        expect(validateZoom(undefined)).toBe("1");
    });

    it("accepts a non-negative integer as-is", () => {
        expect(validateZoom("0")).toBe("0");
        expect(validateZoom("3")).toBe("3");
    });

    it("rejects non-integers and negatives", () => {
        expect(() => validateZoom("1.5")).toThrow(/non-negative integer/);
        expect(() => validateZoom("x")).toThrow(/non-negative integer/);
        expect(() => validateZoom("-1")).toThrow(/non-negative integer/);
    });
});

describe("resolvePark", () => {
    const saveDir = join("/data", "OpenRCT2", "save");

    it("resolves a bare name against the save dir", () => {
        expect(resolvePark("my-park.park", saveDir)).toBe(
            join(saveDir, "my-park.park"),
        );
    });

    it("passes an absolute path through unchanged", () => {
        const abs = resolve("/elsewhere/other.park");
        expect(isAbsolute(abs)).toBe(true);
        expect(resolvePark(abs, saveDir)).toBe(abs);
    });
});

describe("resolveOut", () => {
    const cwd = resolve("/work/dir");

    it("resolves a relative path against cwd", () => {
        expect(resolveOut("out.png", cwd)).toBe(resolve(cwd, "out.png"));
    });

    it("passes an absolute path through unchanged", () => {
        const abs = resolve("/tmp/out.png");
        expect(resolveOut(abs, cwd)).toBe(abs);
    });
});
