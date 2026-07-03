import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { getPath, readConfig } from "../client/localConfig.mjs";

// getPath resolves a machine path from an env var, falling back to config/local-dev.json. We test the observable behaviour without depending on the gitignored real config file: env-var-wins and the missing-key throw. readConfig is tested against temp fixtures.

describe("readConfig", () => {
    let dir;
    beforeAll(() => {
        dir = mkdtempSync(join(tmpdir(), "probe-cfg-"));
    });
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    it("returns {} when the config file is absent", () => {
        expect(readConfig(join(dir, "nope.json"))).toEqual({});
    });

    it("parses a present config file", () => {
        const path = join(dir, "good.json");
        writeFileSync(path, JSON.stringify({ OPENRCT2_BIN: "/x" }));
        expect(readConfig(path)).toEqual({ OPENRCT2_BIN: "/x" });
    });

    it("throws a pointed error on malformed JSON", () => {
        const path = join(dir, "bad.json");
        writeFileSync(path, "{ not json");
        expect(() => readConfig(path)).toThrow(/is not valid JSON/);
    });
});

describe("getPath", () => {
    const KEY = "OPENRCT2_BIN";
    const ABSENT_KEY = "PROBE_TEST_DEFINITELY_UNSET_KEY";

    afterEach(() => {
        delete process.env[KEY];
        delete process.env[ABSENT_KEY];
    });

    it("returns the env var when it is set", () => {
        process.env[KEY] = "/sentinel/openrct2";
        expect(getPath(KEY)).toBe("/sentinel/openrct2");
    });

    it("throws a pointed message when neither env nor config supplies the key", () => {
        expect(() => getPath(ABSENT_KEY)).toThrow(/is not set/);
    });
});
