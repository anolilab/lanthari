import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import fingerprintBeforeChoice from "@/lib/site-check/rules/consent/fingerprint-before-choice";
import tcfConsentAfterReject from "@/lib/site-check/rules/consent/tcf-consent-after-reject";
import tcfConsentBeforeChoice from "@/lib/site-check/rules/consent/tcf-consent-before-choice";
import { runRules } from "@/lib/site-check/rules/run-rules";
import type { ConsentCapture, PageSnapshot } from "@/lib/site-check/snapshot";
import { captured, makeCapture, makeSnapshot } from "@/lib/site-check/snapshot-fixture";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const tcString = (purposes: readonly number[], vendors: readonly number[]): string => {
    const bits: number[] = [];
    const write = (value: number, count: number): void => {
        for (let index = count - 1; index >= 0; index -= 1) {
            bits.push((value >> index) & 1);
        }
    };

    write(2, 6);
    write(1, 36);
    write(1, 36);
    write(42, 12);
    write(1, 12);
    write(0, 6);
    write(0, 12);
    write(100, 12);
    write(4, 6);
    write(1, 1);
    write(0, 1);
    write(0, 12);
    let mask = 0;

    for (const purpose of purposes) {
        mask |= 1 << (24 - purpose);
    }

    write(mask, 24);
    write(0, 24);
    write(0, 1);
    write(0, 12);
    write(5, 16);
    write(0, 1);

    for (let vendor = 1; vendor <= 5; vendor += 1) {
        write(vendors.includes(vendor) ? 1 : 0, 1);
    }

    while (bits.length % 6 !== 0) {
        bits.push(0);
    }

    let result = "";

    for (let index = 0; index < bits.length; index += 6) {
        let value = 0;

        for (let offset = 0; offset < 6; offset += 1) {
            value = (value << 1) | (bits[index + offset] ?? 0);
        }

        result += ALPHABET[value] ?? "";
    }

    return result;
};

const signalsOf = (value: string, fingerprint = { audioContext: 0, canvasToDataURL: 0 }) => ({
    cmpGlobals: ["__tcfapi"],
    fingerprint,
    iframes: 1,
    shadowRoots: 2,
    tcStrings: [{ name: "euconsent-v2", source: "cookie" as const, value }],
});

const withStates = (none: PageSnapshot[], reject: PageSnapshot[] = []): ConsentCapture =>
    makeCapture({
        states: {
            accept: captured("accept"),
            gpc: captured("gpc"),
            none: captured("none", none),
            reject: captured("reject", reject.length > 0 ? reject : [makeSnapshot({ phase: "after-reload", state: "reject" })]),
        },
    });

describe("consent-tcf-consent-before-choice", () => {
    it("reports consent purposes and vendors recorded before any choice", () => {
        const capture = withStates([makeSnapshot({ signals: signalsOf(tcString([1, 3], [2, 4])) })]);

        expect(runRules([tcfConsentBeforeChoice], capture).map((finding) => finding.values)).toStrictEqual([
            { purposeCount: 2, url: "https://example.test", vendorCount: 2, vendorListVersion: 100 },
        ]);
    });

    it("stays silent when the string records no consent", () => {
        const capture = withStates([makeSnapshot({ signals: signalsOf(tcString([], [])) })]);

        expect(runRules([tcfConsentBeforeChoice], capture)).toStrictEqual([]);
    });

    it("reports a state that could not be captured as not tested", () => {
        const clean = makeCapture();
        const capture = { ...clean, states: { ...clean.states, none: { reason: "deadline" as const, state: "none" as const, status: "not-tested" as const } } };

        expect(runRules([tcfConsentBeforeChoice], capture).map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(
            catalogProblems(tcfConsentBeforeChoice, [{ purposeCount: 2, url: "https://example.test", vendorCount: 2, vendorListVersion: 100 }]),
        ).toStrictEqual([]);
    });
});

describe("consent-tcf-consent-after-reject", () => {
    it("reports consent still recorded after rejecting", () => {
        const capture = withStates([makeSnapshot()], [makeSnapshot({ phase: "after-reload", state: "reject", signals: signalsOf(tcString([2], [1])) })]);

        expect(runRules([tcfConsentAfterReject], capture).map((finding) => finding.values)).toStrictEqual([
            { purposeCount: 1, url: "https://example.test", vendorCount: 1, vendorListVersion: 100 },
        ]);
    });

    it("has a complete catalog", () => {
        expect(
            catalogProblems(tcfConsentAfterReject, [{ purposeCount: 1, url: "https://example.test", vendorCount: 1, vendorListVersion: 100 }]),
        ).toStrictEqual([]);
    });
});

describe("consent-fingerprinting-before-choice", () => {
    it("reports canvas and audio calls before any choice", () => {
        const capture = withStates([makeSnapshot({ signals: signalsOf("", { audioContext: 2, canvasToDataURL: 1 }) })]);

        expect(runRules([fingerprintBeforeChoice], capture).map((finding) => finding.values)).toStrictEqual([
            { audio: 2, canvas: 1, url: "https://example.test" },
        ]);
    });

    it("stays silent without calls or signals", () => {
        expect(runRules([fingerprintBeforeChoice], withStates([makeSnapshot({ signals: signalsOf("") })]))).toStrictEqual([]);
        expect(runRules([fingerprintBeforeChoice], withStates([makeSnapshot()]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(fingerprintBeforeChoice, [{ audio: 2, canvas: 1, url: "https://example.test" }])).toStrictEqual([]);
    });
});
