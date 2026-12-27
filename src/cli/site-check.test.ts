import { describe, expect, it } from "vitest";

import type { Io } from "@/cli/site-check";
import { isThresholdReached, parseOptions, runCli } from "@/cli/site-check";
import type { Finding } from "@/lib/site-check/types";

const finding = (severity: Finding["severity"]): Finding => {
    return {
        basis: [{ kind: "convention", reference: "A test convention" }],
        group: "seo",
        kind: "measured",
        needsLegalReview: false,
        ruleId: "seo-title-missing",
        severity,
        state: "found",
        stepKey: "seo-metadata",
        values: { count: 1, url: "https://example.test/" },
    };
};

const run = async (argv: string[], findings: Finding[] = [], isStartLoaded = true) => {
    const out: string[] = [];
    const error: string[] = [];
    const scan: NonNullable<Io["scan"]> = async () => {
        return {
            findings,
            notTested: [],
            pages: { known: 3, notReached: 0, read: 3, sections: 1 },
            pagesChecked: 3,
            site: "example.test",
            startLoaded: isStartLoaded,
        };
    };
    const code = await runCli(argv, {
        err: (text) => {
            error.push(text);
        },
        out: (text) => {
            out.push(text);
        },
        scan,
    });

    return { code, err: error.join(""), out: out.join("") };
};

describe("the command-line check", () => {
    it("reads the address and the options, with defaults", () => {
        expect(parseOptions(["example.com"])).toStrictEqual({ failOn: "high", locale: "en", url: "example.com" });
        expect(parseOptions(["example.com", "--locale", "de", "--fail-on", "low"])).toStrictEqual({ failOn: "low", locale: "de", url: "example.com" });
    });

    it.each([[[]], [["a.com", "b.com"]], [["a.com", "--locale", "fr"]], [["a.com", "--fail-on", "critical"]], [["a.com", "--nope"]]])(
        "refuses the arguments %j",
        (argv) => {
            expect(parseOptions(argv)).toHaveProperty("error");
        },
    );

    it("reaches the threshold only at or above its severity", () => {
        const counts = { high: 0, low: 1, medium: 0 };

        expect(isThresholdReached(counts, "low")).toBe(true);
        expect(isThresholdReached(counts, "medium")).toBe(false);
        expect(isThresholdReached(counts, "high")).toBe(false);
        expect(isThresholdReached({ high: 1, low: 0, medium: 0 }, "none")).toBe(false);
    });

    it("prints the report as JSON, a summary on the error stream, and exits 0 when nothing reaches the threshold", async () => {
        const { code, err, out } = await run(["https://example.test"], [finding("low")]);

        expect(code).toBe(0);
        expect(JSON.parse(out)).toMatchObject({ locale: "en", schemaVersion: 1, site: "example.test" });
        expect(err).toContain("1 findings (0 high, 0 medium, 1 low)");
    });

    it("exits 1 when a finding reaches the threshold", async () => {
        const lowFails = await run(["example.test", "--fail-on", "low"], [finding("low")]);
        const highFails = await run(["example.test"], [finding("high")]);

        expect([lowFails.code, highFails.code]).toStrictEqual([1, 1]);
    });

    it("exits 2 and prints no report for a wrong argument, a private address or a start page that did not answer", async () => {
        for (const result of [await run([]), await run(["http://127.0.0.1/"]), await run(["example.test"], [], false)]) {
            expect(result.code).toBe(2);
            expect(result.out).toBe("");
            expect(result.err.length).toBeGreaterThan(0);
        }
    });
});
