import { describe, expect, it } from "vitest";

import type { BuildOptions } from "@/lib/site-check/report/model";
import { BANNER_NOT_RECOGNISED, buildReport, COVER_LIMIT } from "@/lib/site-check/report/model";
import { UNKNOWN } from "@/lib/site-check/report/not-run";
import { SAMPLE_PAGES_CHECKED, SAMPLE_SCANNED_ON, SAMPLE_SITE, sampleFindings, sampleRules, sampleSteps } from "@/lib/site-check/report/sample";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { METHOD_NOTE } from "@/lib/site-check/rules/method-note";
import type { Finding, FindingState, Group, Severity } from "@/lib/site-check/types";
import { LOCALES } from "@/lib/site-check/types";
import { RULES_AS_OF, RULES_VERSION } from "@/lib/site-check/version";

const options: BuildOptions = {
    locale: "de",
    pagesChecked: SAMPLE_PAGES_CHECKED,
    rules: sampleRules,
    scannedOn: SAMPLE_SCANNED_ON,
    site: SAMPLE_SITE,
    steps: sampleSteps,
};

const sortedBy = <T>(list: Iterable<T>, compare: (a: T, b: T) => number): T[] => {
    const copy = [...list];

    copy.sort(compare);

    return copy;
};

const sortedStrings = (list: Iterable<string>): string[] => sortedBy(list, (a, b) => a.localeCompare(b));

const sample = (overrides: Partial<BuildOptions> = {}) => buildReport(sampleFindings, { ...options, ...overrides });

const bySeverity = (severity: Severity) =>
    sampleFindings.filter((finding) => finding.severity === severity && !["not-applicable", "not-tested"].includes(finding.state));

const withSeverity = (finding: Finding, severity: Severity, state: FindingState = "found"): Finding => {
    return { ...finding, severity, state };
};

describe("the sample scan", () => {
    it("has a finding of every severity, group and state", () => {
        const severities = new Set<Severity>(sampleFindings.map((finding) => finding.severity));
        const groups = new Set<Group>(sampleFindings.map((finding) => finding.group));
        const states = new Set<FindingState>(sampleFindings.map((finding) => finding.state));

        expect(sortedStrings(severities)).toStrictEqual(["high", "low", "medium", "ok"]);
        expect(sortedStrings(groups)).toStrictEqual(["accessibility", "consent", "legal-pages", "seo", "shop", "technical"]);
        expect(sortedStrings(states)).toStrictEqual(["found", "not-applicable", "not-found-by-text-search", "not-tested", "ok", "owner-question"]);
    });

    it("has complete messages in both languages that follow the machine-checkable writing rules", () => {
        for (const rule of sampleRules) {
            expect(
                catalogProblems(
                    rule,
                    rule.evaluate(undefined).map((entry) => entry.values),
                ),
            ).toStrictEqual([]);
        }
    });

    it("has unique rule ids, steps for every step key and a quote at the length limit", () => {
        const ids = sampleRules.map((rule) => rule.id);
        const keys = new Set(sampleSteps.map((step) => step.key));

        expect(new Set(ids).size).toBe(ids.length);

        for (const rule of sampleRules) {
            expect(keys.has(rule.stepKey), rule.id).toBe(true);
        }

        const quote = sampleFindings.find((finding) => finding.ruleId === "legal-privacy-claim")?.values.quote;

        expect(String(quote)).toHaveLength(200);
    });
});

describe("buildReport", () => {
    it("counts the severities and they add up", () => {
        const { counts } = sample();

        expect(counts.high).toBe(bySeverity("high").length);
        expect(counts.medium).toBe(bySeverity("medium").length);
        expect(counts.low).toBe(bySeverity("low").length);
        expect(counts.ok).toBe(bySeverity("ok").length);
        expect(counts.total).toBe(counts.high + counts.medium + counts.low);
        expect(counts.total + counts.ok + sample().notTested.length).toBe(sampleFindings.length);
    });

    it("keeps tests that did not run out of the counts and the findings", () => {
        const report = sample();
        const shownRuleIds = new Set([...report.groups.flatMap((group) => group.findings), ...report.fine].map((finding) => finding.ruleId));

        expect(report.notTested.map((item) => item.ruleId)).toStrictEqual(["consent-gpc-signal", "shop-checkout-flow", "a11y-captions", "tech-hreflang"]);
        expect(report.notTested.map((item) => item.state)).toStrictEqual(["not-tested", "not-tested", "not-applicable", "not-applicable"]);

        for (const item of report.notTested) {
            expect(shownRuleIds.has(item.ruleId), item.ruleId).toBe(false);
            expect(item.reason.length).toBeGreaterThan(0);
        }
    });

    it("keeps the rule's own text for a note on the method, and gives the row its code", () => {
        const checkout = sampleFindings.find((finding) => finding.ruleId === "shop-checkout-flow");

        expect(checkout).toBeDefined();

        const own = buildReport(checkout ? [{ ...checkout, values: {} }] : [], options).notTested[0];
        const [note] = buildReport(checkout ? [{ ...checkout, values: { reason: METHOD_NOTE } }] : [], options).notTested;

        expect(note?.reasonCode).toBe(METHOD_NOTE);
        expect(note?.reason).toStrictEqual(own?.reason);
        expect(note?.reason.map((segment) => segment.value).join("")).not.toBe(UNKNOWN.de);
    });

    it("gives each not-run result its own id, also when one rule reports several", () => {
        const gpc = sampleFindings.find((finding) => finding.ruleId === "consent-gpc-signal");

        expect(gpc).toBeDefined();

        const report = buildReport([...sampleFindings, ...(gpc ? [gpc, gpc] : [])], options);
        const ids = report.notTested.map((item) => item.id);

        expect(report.notTested.filter((item) => item.ruleId === "consent-gpc-signal")).toHaveLength(3);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("lists a fine finding apart from the findings to fix and never counts it as one", () => {
        const report = sample();

        expect(report.fine.every((finding) => finding.severity === "ok")).toBe(true);
        expect(report.groups.flatMap((group) => group.findings).every((finding) => finding.severity !== "ok")).toBe(true);
        expect(report.fine.map((finding) => finding.ruleId)).toContain("consent-banner-present");
    });

    it("puts a finding with the state ok into the fine list even when its rule has a higher severity", () => {
        const [first] = sampleFindings;

        if (!first) {
            throw new Error("the sample scan is empty");
        }

        const report = buildReport([withSeverity(first, "high", "ok")], options);

        expect(report.counts).toStrictEqual({ high: 0, low: 0, medium: 0, ok: 1, total: 0 });
        expect(report.fine).toHaveLength(1);
    });

    it("shows a step only when a finding carries its key, with the ids of those findings", () => {
        const report = sample();

        expect(report.steps.map((step) => step.key)).toStrictEqual(sampleSteps.map((step) => step.key));
        // The two fine findings of the group carry the step key too and stay out of the list.
        expect(report.steps.find((step) => step.key === "seo-metadata")?.findingIds).toStrictEqual(["SE1", "SE2", "SE3", "SE4", "SE5"]);
    });

    it("leaves out a step without findings", () => {
        const onlyConsent = sampleFindings.filter((finding) => finding.group === "consent");
        const report = buildReport(onlyConsent, options);

        expect(report.steps.map((step) => step.key)).toStrictEqual(["consent-first"]);
    });

    it("does not let a fine finding start a step", () => {
        const fineOnly = sampleFindings.filter((finding) => finding.severity === "ok");
        const report = buildReport(fineOnly, options);

        expect(report.steps).toStrictEqual([]);
        expect(report.counts.total).toBe(0);
    });

    it("reads the steps from steps.ts when none are given", () => {
        const report = buildReport(sampleFindings, { ...options, steps: undefined });

        expect(report.steps.map((step) => step.key)).toStrictEqual(["seo-metadata"]);
    });

    it("puts the six highest findings on the cover and counts the rest", () => {
        const high = bySeverity("high");

        expect(high.length).toBeGreaterThan(COVER_LIMIT);
        expect(sample().cover.items).toHaveLength(COVER_LIMIT);
        expect(sample().cover.more).toBe(high.length - COVER_LIMIT);
        expect(sample().cover.more).toBe(1);

        const six = buildReport(
            sampleFindings.filter((finding) => !(finding.severity === "high" && finding.ruleId === "tech-test-pages")),
            options,
        );

        expect(six.cover.items).toHaveLength(COVER_LIMIT);
        expect(six.cover.more).toBe(0);
    });

    it("sorts the findings of a group by severity and then by rule id", () => {
        const { groups } = sample();

        for (const { findings } of groups) {
            const order = findings.map((finding) => [["high", "medium", "low"].indexOf(finding.severity), finding.ruleId] as const);
            const sorted = sortedBy(order, (a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));

            expect(order).toStrictEqual(sorted);
        }

        expect(groups.map((entry) => entry.group)).toStrictEqual(["consent", "legal-pages", "shop", "accessibility", "seo", "technical"]);
    });

    it("gives every finding its own id, also when a rule returns several", () => {
        const report = sample();
        const all = [...report.groups.flatMap((entry) => entry.findings), ...report.fine];
        const ids = all.map((finding) => finding.id);

        expect(new Set(ids).size).toBe(ids.length);
        expect(report.groups.find((entry) => entry.group === "seo")?.findings.map((finding) => finding.id)).toStrictEqual(["SE1", "SE2", "SE3", "SE4", "SE5"]);
        expect(all.filter((finding) => finding.ruleId === "seo-h1-count")).toHaveLength(2);
    });

    it("lists every source once", () => {
        const { sources } = sample();
        const keys = sources.map((source) => `${source.kind}|${source.reference}|${source.url ?? ""}`);
        const used = sampleFindings.flatMap((finding) => finding.basis).length;

        expect(new Set(keys).size).toBe(keys.length);
        expect(used).toBeGreaterThan(sources.length);
        expect(sources.filter((source) => source.reference === "TDDDG § 25 Abs. 1")).toHaveLength(1);
        expect(sources.map((source) => source.kind)).toContain("convention");
    });

    it("keeps the later read date when two findings cite the same source", () => {
        const first = sampleFindings.find((finding) => finding.basis.length > 0);

        if (!first) {
            throw new Error("no finding with a basis");
        }

        const source = first.basis[0];

        if (!source) {
            throw new Error("no basis");
        }

        const later: Finding = { ...first, basis: [{ ...source, readOn: "2026-12-01" }] };
        const { sources } = buildReport([first, later], options);

        expect(sources.find((entry) => entry.reference === source.reference)?.readOn).toBe("2026-12-01");
    });

    it("renders the messages as segments, with values as text and code spans from the template only", () => {
        const [first] = sample().cover.items;

        expect(first?.observation).toStrictEqual([
            { kind: "text", value: "Die Startseite lädt vor jeder Einwilligung 4 Skripte von " },
            { kind: "code", value: "tracker.example" },
            { kind: "text", value: "." },
        ]);
    });

    it("does not turn a value that looks like markup or a code span into anything but text", () => {
        const [first] = sampleFindings;

        if (!first) {
            throw new Error("the sample scan is empty");
        }

        const hostile: Finding = { ...first, values: { count: 1, host: "<img src=x onerror=alert(1)>`" } };
        const [item] = buildReport([hostile], options).cover.items;

        expect(item?.observation.map((segment) => segment.value).join("")).toContain("<img src=x onerror=alert(1)>`");
        expect(item?.observation.filter((segment) => segment.kind === "code")).toHaveLength(1);
    });

    it("builds the same structure in both languages", () => {
        const [de, en] = LOCALES.map((locale) => sample({ locale }));

        expect(en?.groups.map((entry) => entry.findings.map((finding) => finding.id))).toStrictEqual(
            de?.groups.map((entry) => entry.findings.map((finding) => finding.id)),
        );
        expect(en?.counts).toStrictEqual(de?.counts);
        expect(en?.steps[0]?.title).not.toBe(de?.steps[0]?.title);
    });

    it("fails loudly for a finding whose rule has no messages", () => {
        expect(() => buildReport(sampleFindings, { ...options, rules: sampleRules.slice(1) })).toThrow("consent-pre-tracking");
    });

    it("lists every group the scan covered, also those with nothing to fix", () => {
        expect(sample().coveredGroups).toStrictEqual(["consent", "legal-pages", "shop", "accessibility", "seo", "technical"]);
        expect(
            buildReport(
                sampleFindings.filter((finding) => finding.group === "seo"),
                options,
            ).coveredGroups,
        ).toStrictEqual(["seo"]);
    });

    it("carries the rule-set version and its date, whatever the scan date", () => {
        const report = sample({ scannedOn: "2027-03-01" });

        expect(report.rulesVersion).toBe(RULES_VERSION);
        expect(report.rulesAsOf).toBe(RULES_AS_OF);
        expect(report.scannedOn).toBe("2027-03-01");
    });

    it("marks a not-tested entry whose reason is an unrecognised banner, with the tool hint", () => {
        const banner = sample().notTested.filter((item) => item.reasonId === BANNER_NOT_RECOGNISED);

        expect(banner.map((item) => item.ruleId)).toStrictEqual(["consent-gpc-signal"]);
        expect(banner[0]?.consentTool).toBe("banner-kit-4");
        expect(sample().notTested.filter((item) => item.reasonId === undefined)).toHaveLength(3);
    });

    it("ignores a reason id it does not know and a hint that is not text", () => {
        const gpc = sampleFindings.find((finding) => finding.ruleId === "consent-gpc-signal");

        expect(gpc).toBeDefined();

        const odd: Finding[] = gpc ? [{ ...gpc, values: { consentTool: 7, reasonId: "something-else" } }] : [];
        const [item] = buildReport(odd, options).notTested;

        expect(item).toMatchObject({ consentTool: undefined, reasonId: undefined });
    });

    it("carries the scan facts through", () => {
        const report = sample();

        expect(report).toMatchObject({
            pagesChecked: SAMPLE_PAGES_CHECKED,
            rulesAsOf: RULES_AS_OF,
            rulesVersion: RULES_VERSION,
            scannedOn: SAMPLE_SCANNED_ON,
            site: SAMPLE_SITE,
        });
    });
});

describe("fix recipes in the report", () => {
    const recipe = {
        change: { de: "Den Header `Strict-Transport-Security` senden.", en: "Send the `Strict-Transport-Security` header." },
        examples: [{ code: "Strict-Transport-Security: max-age=31536000", language: "http", note: { de: "Ein Jahr.", en: "One year." } }],
        location: "server" as const,
        verify: { de: "Die Antwort trägt den Header.", en: "The response carries the header." },
    };
    const problem = sampleFindings.find((finding) => finding.severity !== "ok" && finding.state === "found");
    const fineOne = sampleFindings.find((finding) => finding.severity === "ok" && finding.state === "found");
    const withRecipe = (ruleIds: ReadonlyArray<string | undefined>) => sampleRules.map((rule) => (ruleIds.includes(rule.id) ? { ...rule, fix: recipe } : rule));
    const build = (locale: "de" | "en") =>
        buildReport(sampleFindings, {
            locale,
            pagesChecked: SAMPLE_PAGES_CHECKED,
            rules: withRecipe([problem?.ruleId, fineOne?.ruleId]),
            scannedOn: SAMPLE_SCANNED_ON,
            site: SAMPLE_SITE,
            steps: sampleSteps,
        });
    const all = (locale: "de" | "en") => {
        const report = build(locale);

        return [...report.groups.flatMap((entry) => entry.findings), ...report.fine];
    };

    it.each(["de", "en"] as const)("gives a finding its rule's recipe in %s", (locale) => {
        const found = all(locale).find((finding) => finding.ruleId === problem?.ruleId && finding.severity !== "ok");

        expect(found?.fix).toStrictEqual({
            change: recipe.change[locale],
            examples: [{ code: recipe.examples[0]?.code, language: "http", note: recipe.examples[0]?.note[locale] }],
            location: "server",
            requiresHumanReview: false,
            verify: recipe.verify[locale],
        });
    });

    it("never on a finding that is fine, and not without a recipe", () => {
        expect(
            all("en")
                .filter((finding) => finding.severity === "ok")
                .every((finding) => finding.fix === undefined),
        ).toBe(true);
        expect(
            all("en")
                .filter((finding) => finding.ruleId !== problem?.ruleId)
                .every((finding) => finding.fix === undefined),
        ).toBe(true);
    });
});
