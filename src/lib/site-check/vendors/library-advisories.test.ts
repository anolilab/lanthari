import { describe, expect, it } from "vitest";

import { toAdvisories } from "../../../../scripts/update-library-advisories.mjs";
import advisoryData from "@/lib/site-check/data/library-advisories.generated.json" with { type: "json" };
import { PAGE_LIBRARIES } from "@/lib/site-check/data/page-libraries";
import { advisoriesOf, cleanVersionAfter } from "@/lib/site-check/vendors/library-advisories";

describe("advisoriesOf", () => {
    it("takes the bounds of a range as the database means them", () => {
        // CVE-2020-11022: from 1.12.0, fixed in 3.5.0. CVE-2020-11023: from 1.0.3, fixed in 3.5.0.
        expect(advisoriesOf("jQuery", "3.4.1").map((advisory) => advisory.id)).toStrictEqual(["CVE-2020-11023", "CVE-2020-11022"]);
        expect(advisoriesOf("jQuery", "3.5.0")).toStrictEqual([]);
        // CVE-2024-6485 names 3.4.1 as the last affected version and no fixed one.
        expect(advisoriesOf("Bootstrap", "3.4.1")).toContainEqual({ fixedIn: undefined, id: "CVE-2024-6485" });
    });

    it("compares numbers, not text, and gives the fixed version of the line the version is in", () => {
        expect(advisoriesOf("Lodash", "4.17.9").length).toBeGreaterThan(0);
        expect(advisoriesOf("Bootstrap", "3.4.0")).toContainEqual({ fixedIn: "3.4.1", id: "CVE-2019-8331" });
        expect(advisoriesOf("Bootstrap", "4.3.0")).toContainEqual({ fixedIn: "4.3.1", id: "CVE-2019-8331" });
    });

    it("does not take a release for the pre-releases before it", () => {
        // CVE-2025-59472 ends at 15.0.0-canary.205 in that line, so the release has not got it.
        expect(advisoriesOf("Next.js", "15.0.0").map((advisory) => advisory.id)).not.toContain("CVE-2025-59472");
        expect(advisoriesOf("Next.js", "16.0.0").map((advisory) => advisory.id)).toContain("CVE-2025-59472");
    });

    it("knows nothing about a library that is not in the list", () => {
        expect(advisoriesOf("Unknown", "1.0.0")).toStrictEqual([]);
    });
});

describe("cleanVersionAfter", () => {
    it("names a version that no advisory names, across release lines", () => {
        expect(cleanVersionAfter("jQuery", "1.12.4")).toBe("3.5.0");

        for (const version of ["12.0.0", "13.4.0", "14.1.0", "15.0.0"]) {
            const clean = cleanVersionAfter("Next.js", version);

            expect(clean).toBeDefined();
            expect(advisoriesOf("Next.js", clean ?? "")).toStrictEqual([]);
        }
    });

    it("names none when an advisory has no fix", () => {
        expect(cleanVersionAfter("AngularJS", "1.8.3")).toBeUndefined();
    });
});

describe("library-advisories.generated.json", () => {
    it("has the packages of the list and no other", () => {
        expect(Object.keys(advisoryData.packages).sort()).toStrictEqual(PAGE_LIBRARIES.map((library) => library.npm).sort());
    });
});

describe("update-library-advisories", () => {
    const entry = (over: Record<string, unknown>): Record<string, unknown> => {
        return {
            affected: [{ package: { ecosystem: "npm", name: "x" }, ranges: [{ events: [{ introduced: "0" }, { fixed: "1.2.0" }], type: "SEMVER" }] }],
            aliases: ["CVE-2020-1"],
            database_specific: { severity: "HIGH" },
            id: "GHSA-1",
            ...over,
        };
    };

    it("keeps the number and the ranges of the package, and drops withdrawn, low and malware entries", () => {
        const other = { package: { ecosystem: "npm", name: "y" }, ranges: [{ events: [{ introduced: "0" }], type: "SEMVER" }] };
        const base = entry({});

        expect(
            toAdvisories("x", [
                { ...base, affected: [...(base.affected as unknown[]), other] },
                entry({ id: "GHSA-2", withdrawn: "2024-01-01T00:00:00Z" }),
                entry({ database_specific: { severity: "LOW" }, id: "GHSA-3" }),
                entry({ id: "MAL-2024-1" }),
            ]),
        ).toStrictEqual([{ id: "CVE-2020-1", ranges: [{ before: "1.2.0", from: "0" }] }]);
    });

    it("puts CVE numbers first, the newest at the top", () => {
        const ids = [["CVE-2020-1"], [], ["CVE-2021-1"]].map((aliases, index) => entry({ aliases, id: `GHSA-${String(index)}` }));

        expect(toAdvisories("x", ids).map((advisory: { id: string }) => advisory.id)).toStrictEqual(["CVE-2021-1", "CVE-2020-1", "GHSA-1"]);
    });

    it("reads versions that are listed one by one, and GitHub's own number when there is no CVE", () => {
        const affected = [{ package: { ecosystem: "npm", name: "x" }, versions: ["3.4.1"] }];

        expect(toAdvisories("x", [entry({ affected, aliases: [], id: "GHSA-4" })])).toStrictEqual([
            { id: "GHSA-4", ranges: [{ from: "3.4.1", through: "3.4.1" }] },
        ]);
    });

    it("fails on an entry without any version of the package", () => {
        expect(() => toAdvisories("x", [entry({ affected: [] })])).toThrow("names no version");
    });
});
