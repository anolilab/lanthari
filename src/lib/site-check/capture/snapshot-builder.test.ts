import { describe, expect, it } from "vitest";

import type { RawFacts } from "@/lib/site-check/capture/collect";
import type { SnapshotInput } from "@/lib/site-check/capture/snapshot-builder";
import { buildSnapshot, MAX_HTML } from "@/lib/site-check/capture/snapshot-builder";

const facts = (overrides: Partial<RawFacts> = {}): RawFacts => {
    return {
        bannerCoversViewport: false,
        buttons: [],
        forms: [],
        hasChallengeMarker: false,
        headings: [],
        links: [],
        meta: [],
        textLength: 5000,
        title: "Start",
        toggles: [],
        viewport: { height: 800, width: 1280 },
        ...overrides,
    };
};

const input = (overrides: Partial<SnapshotInput> = {}): SnapshotInput => {
    return {
        cookies: [],
        document: { headers: { "content-type": "text/html" }, setCookie: [], status: 200 },
        facts: facts(),
        html: "<html></html>",
        phase: "first-load",
        requests: [],
        site: "example.test",
        state: "none",
        storage: [],
        url: "https://example.test/",
        ...overrides,
    };
};

describe("buildSnapshot", () => {
    it("classifies cookies by party and marks the consent tool's own", () => {
        const snapshot = buildSnapshot(
            input({
                cookies: [
                    { domain: ".example.test", expires: -1, httpOnly: false, name: "cmplz_consent_status", sameSite: "Lax", secure: true, value: "deny" },
                    { domain: ".tracker.test", expires: 1_900_000_000, httpOnly: true, name: "uid", sameSite: "None", secure: true, value: "x".repeat(300) },
                ],
                phase: "after-click",
            }),
        );

        expect(snapshot.cookies[0]).toMatchObject({ belongsToConsentTool: true, party: "first", phase: "after-click", sameSite: "lax" });
        expect(snapshot.cookies[0]?.expires).toBeUndefined();
        expect(snapshot.cookies[1]).toMatchObject({ belongsToConsentTool: false, expires: 1_900_000_000, httpOnly: true, party: "third", sameSite: "none" });
        expect(snapshot.cookies[1]?.value).toHaveLength(200);
    });

    it("cuts storage values to 200 characters and marks the consent tool's entries", () => {
        const snapshot = buildSnapshot(
            input({
                storage: [
                    { key: "c15t", kind: "local", value: "{}" },
                    { key: "draft", kind: "session", value: "y".repeat(500) },
                ],
            }),
        );

        expect(snapshot.storage[0]).toMatchObject({ belongsToConsentTool: true, kind: "local" });
        expect(snapshot.storage[1]?.belongsToConsentTool).toBe(false);
        expect(snapshot.storage[1]?.value).toHaveLength(200);
    });

    it("cuts the page source to 2 MB", () => {
        expect(buildSnapshot(input({ html: "a".repeat(MAX_HTML + 10) })).html).toHaveLength(MAX_HTML);
    });

    it("adds the contrast ratio and the composited colours to a button", () => {
        const snapshot = buildSnapshot(
            input({
                facts: facts({
                    buttons: [
                        {
                            backgroundLayers: ["rgb(0, 0, 0)"],
                            bounds: { height: 40, width: 120, x: 10, y: 700 },
                            color: "rgb(255, 255, 255)",
                            fontSize: 16,
                            fontWeight: 700,
                            isInViewport: true,
                            layer: "first",
                            text: "Accept",
                        },
                    ],
                }),
            }),
        );

        expect(snapshot.buttons).toStrictEqual([
            {
                background: "rgb(0, 0, 0)",
                bounds: { height: 40, width: 120, x: 10, y: 700 },
                color: "rgb(255, 255, 255)",
                contrast: 21,
                fontSize: 16,
                fontWeight: 700,
                isInViewport: true,
                layer: "first",
                text: "Accept",
            },
        ]);
    });

    it("flags a challenge page", () => {
        expect(buildSnapshot(input({ document: { headers: { "cf-mitigated": "challenge" }, setCookie: [], status: 403 } })).challengePage).toBe(true);
        expect(buildSnapshot(input()).challengePage).toBe(false);
    });

    it("keeps the headers and the Set-Cookie lines apart and carries the phase and state", () => {
        const snapshot = buildSnapshot(
            input({ document: { headers: { server: "x" }, setCookie: ["a=1; HttpOnly"], status: 200 }, phase: "after-reload", state: "gpc" }),
        );

        expect(snapshot).toMatchObject({ headers: { server: "x" }, phase: "after-reload", setCookie: ["a=1; HttpOnly"], state: "gpc", status: 200 });
    });
});
