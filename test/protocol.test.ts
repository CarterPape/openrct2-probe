import { describe, expect, it } from "vitest";

import {
    buildRideBundle,
    dispatch,
    handleLine,
    safeParkName,
    traceEntryFrom,
} from "../bridge/src/protocol";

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

    it("guards dumpRide against a non-numeric id", () => {
        expect(dispatch({ cmd: "dumpRide" })).toEqual({
            error: "dumpRide needs a numeric id",
        });
        expect(dispatch({ cmd: "dumpRide", id: "3" })).toEqual({
            error: "dumpRide needs a numeric id",
        });
    });

    it("guards trace against a missing subcommand", () => {
        expect(dispatch({ cmd: "trace" })).toEqual({
            error: "trace needs start|drain|stop",
        });
    });

    // drain touches only the pure buffer (no game globals), so it's exercised here; with nothing traced it returns an empty batch. start/stop arm and dispose the live subscription and belong to the harness.
    it("drains an empty trace buffer to no entries", () => {
        expect(dispatch({ cmd: "trace", drain: true })).toEqual({
            entries: [],
        });
    });
});

describe("traceEntryFrom", () => {
    // Stubs standing in for a GameActionEventArgs: traceEntryFrom only reads .action/.result/.args, so plain objects exercise every branch of the dual-source ride resolution.
    it("prefers the ride id from the action result (where ridecreate reports it)", () => {
        const entry = traceEntryFrom({
            action: "ridecreate",
            result: { ride: 7 },
            args: { ride: 99 },
        } as unknown as GameActionEventArgs);
        expect(entry).toEqual({ action: "ridecreate", ride: 7 });
    });

    it("falls back to the args ride id when the result carries none", () => {
        const entry = traceEntryFrom({
            action: "ridesetappearance",
            result: {},
            args: { ride: 3 },
        } as unknown as GameActionEventArgs);
        expect(entry).toEqual({ action: "ridesetappearance", ride: 3 });
    });

    it("yields a null ride when neither result nor args carries one", () => {
        const entry = traceEntryFrom({
            action: "setcheataction",
            result: {},
            args: {},
        } as unknown as GameActionEventArgs);
        expect(entry).toEqual({ action: "setcheataction", ride: null });
    });
});

describe("buildRideBundle", () => {
    // A stub standing in for a live Ride: buildRideBundle only reads properties, so a plain object exercises every line without a game. This test doubles as the contract for the curated field set (0007) — including the load-bearing distinction that the set body colour lives in colourSchemes[0].main, not vehicleColours[0].body.
    const stubRide = {
        id: 3,
        name: "Cheese-on-a-Stick Stall 1",
        type: 32,
        classification: "stall",
        status: "open",
        colourSchemes: [{ main: 21, additional: 5, supports: 0 }],
        vehicleColours: [{ body: 1, trim: 2, tertiary: 3 }],
        price: [90, 0],
        excitement: 0,
        intensity: 0,
        nausea: 0,
        object: {
            name: "Cheese-on-a-Stick Stall",
            shopItem: 9,
            shopItemSecondary: 255,
        },
    };

    it("projects the curated field set from a ride", () => {
        expect(buildRideBundle(stubRide as unknown as Ride)).toEqual({
            id: 3,
            name: "Cheese-on-a-Stick Stall 1",
            type: 32,
            classification: "stall",
            status: "open",
            colourSchemes: [{ main: 21, additional: 5, supports: 0 }],
            vehicleColours: [{ body: 1, trim: 2, tertiary: 3 }],
            price: [90, 0],
            excitement: 0,
            intensity: 0,
            nausea: 0,
            object: {
                name: "Cheese-on-a-Stick Stall",
                shopItem: 9,
                shopItemSecondary: 255,
            },
        });
    });

    it("surfaces the set body colour as colourSchemes[0].main (not vehicleColours[0].body)", () => {
        const bundle = buildRideBundle(stubRide as unknown as Ride);
        expect((bundle.colourSchemes as { main: number }[])[0].main).toBe(21);
        expect((bundle.vehicleColours as { body: number }[])[0].body).toBe(1);
    });
});
