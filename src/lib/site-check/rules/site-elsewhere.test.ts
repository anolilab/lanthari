import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import siteElsewhere from "@/lib/site-check/rules/site-elsewhere";

describe("technical-site-elsewhere", () => {
    it("gives one not-tested result that names the host when the start page led to another site", () => {
        const results = siteElsewhere.evaluate(
            scan([], { incomplete: [{ host: "signin.other.test", reason: "other-site", role: "start", url: `${ORIGIN}/` }] }),
        );

        expect(results).toStrictEqual([{ state: "not-tested", values: { count: 1, host: "signin.other.test", reason: "other-site", url: `${ORIGIN}/` } }]);
    });

    it("gives nothing for a site that was read, or whose start page was not read for another reason", () => {
        expect(siteElsewhere.evaluate(scan([pageAt("/", "<p>x</p>")]))).toStrictEqual([]);
        expect(siteElsewhere.evaluate(scan([], { incomplete: [{ reason: "rate-limited", role: "start", url: `${ORIGIN}/` }] }))).toStrictEqual([]);
        expect(
            siteElsewhere.evaluate(scan([], { incomplete: [{ host: "x.other.test", reason: "other-site", role: "robots", url: `${ORIGIN}/robots.txt` }] })),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(siteElsewhere, [{ count: 1, host: "signin.other.test", reason: "other-site", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
