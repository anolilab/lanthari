import { describe, expect, it } from "vitest";

import type { ExposedFilesProbe, ProbedPath } from "@/lib/site-check/http-types";
import { PROBE_FAMILIES, unreadProbeKeys, untestedProbe } from "../../../../../apps/service/lunora/lib/findings";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";
import exposedBackupFile from "@/lib/site-check/rules/technical/exposed-backup-file";
import exposedConfigFile from "@/lib/site-check/rules/technical/exposed-config-file";
import exposedDirectoryListing from "@/lib/site-check/rules/technical/exposed-directory-listing";
import exposedRepository from "@/lib/site-check/rules/technical/exposed-repository";
import securityTxtContactMissing from "@/lib/site-check/rules/technical/security-txt-contact-missing";
import securityTxtExpired from "@/lib/site-check/rules/technical/security-txt-expired";
import securityTxtExpiresMissing from "@/lib/site-check/rules/technical/security-txt-expires-missing";
import securityTxtMissing from "@/lib/site-check/rules/technical/security-txt-missing";
import securityTxtOk from "@/lib/site-check/rules/technical/security-txt-ok";

const EXPOSED = [exposedRepository, exposedConfigFile, exposedBackupFile, exposedDirectoryListing];
const SECURITY_TXT = [securityTxtMissing, securityTxtContactMissing, securityTxtExpiresMissing, securityTxtExpired, securityTxtOk];
const start = pageAt("/", goodHtml());

const entry = (path: string, kind: ProbedPath["kind"], outcome: ProbedPath["outcome"], extra: Partial<ProbedPath> = {}): ProbedPath => {
    return { kind, outcome, path, ...extra };
};
const scanWith = (probe: ExposedFilesProbe | undefined) => scan([start], probe === undefined ? {} : { exposedFiles: probe });
const entries = (...list: ProbedPath[]): ExposedFilesProbe => {
    return { entries: list, origin: ORIGIN };
};
const stateOf = (rules: typeof EXPOSED, probe: ExposedFilesProbe | undefined) =>
    runRules(rules, scanWith(probe)).map((result) => [result.ruleId, result.state]);

describe("the exposed-files rules", () => {
    it("report each exposed path under the rule of its kind, with the address and nothing else", () => {
        const probe = entries(
            entry("/.git/HEAD", "repository", "found"),
            entry("/.svn/entries", "repository", "absent"),
            entry("/.env", "config-file", "found"),
            entry("/backup.zip", "backup-file", "found"),
            entry("/dump.sql", "backup-file", "absent"),
            entry("/uploads/", "directory-listing", "found"),
            entry("/backup/", "directory-listing", "found"),
        );
        const results = runRules(EXPOSED, scanWith(probe));

        expect(results.map((result) => [result.ruleId, result.severity, result.values])).toStrictEqual([
            ["technical-exposed-repository", "high", { url: `${ORIGIN}/.git/HEAD` }],
            ["technical-exposed-config-file", "high", { url: `${ORIGIN}/.env` }],
            ["technical-exposed-backup-file", "high", { url: `${ORIGIN}/backup.zip` }],
            ["technical-exposed-directory-listing", "medium", { url: `${ORIGIN}/uploads/` }],
            ["technical-exposed-directory-listing", "medium", { url: `${ORIGIN}/backup/` }],
        ]);
        expect(results.every((result) => result.state === "found")).toBe(true);
    });

    it("say nothing when every path was asked for and none is exposed", () => {
        const probe = entries(
            entry("/.git/HEAD", "repository", "absent"),
            entry("/.env", "config-file", "absent"),
            entry("/uploads/", "directory-listing", "absent"),
        );

        expect(runRules(EXPOSED, scanWith(probe))).toStrictEqual([]);
    });

    it("carry one row `not tested` for a check that did not probe (the free check), on the first rule of the family only", () => {
        expect(stateOf(EXPOSED, undefined)).toStrictEqual([["technical-exposed-repository", "not-tested"]]);
        expect(runRules(EXPOSED, scanWith(undefined))[0]?.values).toMatchObject({ reason: "not-verified" });
    });

    it("carry one row `not tested` with the reason when the probe did not run", () => {
        expect(runRules(EXPOSED, scanWith({ reason: "start-page" })).map((result) => [result.ruleId, result.state, result.values["reason"]])).toStrictEqual([
            ["technical-exposed-repository", "not-tested", "start-page"],
        ]);
        expect(runRules(EXPOSED, scanWith({ reason: "deadline" })).map((result) => result.values["reason"])).toStrictEqual(["deadline"]);
    });

    it("never read a limited or challenged path as clean: one row `not tested` for each reason, naming its addresses, beside the findings of the others", () => {
        const probe = entries(
            entry("/.git/HEAD", "repository", "not-tested", { reason: "challenge-page" }),
            entry("/.env", "config-file", "found"),
            entry("/backup.zip", "backup-file", "not-tested", { reason: "rate-limited" }),
            entry("/dump.sql", "backup-file", "not-tested", { reason: "challenge-page" }),
            entry("/uploads/", "directory-listing", "absent"),
        );
        const results = runRules(EXPOSED, scanWith(probe));

        expect(results.map((result) => [result.ruleId, result.state, result.values["reason"]])).toStrictEqual([
            ["technical-exposed-repository", "not-tested", "challenge-page"],
            ["technical-exposed-repository", "not-tested", "rate-limited"],
            ["technical-exposed-config-file", "found", undefined],
        ]);
        expect(results[0]?.values).toMatchObject({ addresses: `${ORIGIN}/.git/HEAD\n${ORIGIN}/dump.sql`, count: 2 });
        expect(results[1]?.values).toMatchObject({ addresses: `${ORIGIN}/backup.zip`, count: 1 });
    });

    it("have a complete catalog, a fix recipe and a source that names the security of processing", () => {
        for (const rule of EXPOSED) {
            expect(catalogProblems(rule, [{ url: `${ORIGIN}/.env` }]), rule.id).toStrictEqual([]);
            expect(rule.fix, rule.id).toBeDefined();
            expect(rule.basis.map((basis) => basis.reference)).toStrictEqual(["DSGVO Art. 32 Abs. 1 und 2"]);
            expect(rule.needsLegalReview, rule.id).toBe(true);
            expect(rule.fix?.requiresHumanReview, rule.id).toBe(true);
        }
    });

    it("word the German finding about the path and the kind, never a value", () => {
        const text = exposedConfigFile.messages.de.observation;

        expect(text).toContain("{url}");
        expect(text).toContain("SCHLÜSSEL=Wert");
        expect(text).not.toMatch(/\{(?!url\})/);
    });
});

describe("the security.txt rules", () => {
    const WELL_KNOWN = "/.well-known/security.txt";
    const found = (facts: NonNullable<ProbedPath["facts"]>, path = WELL_KNOWN) => entries(entry(path, "security-txt", "found", { facts }));
    const states = (probe: ExposedFilesProbe | undefined) =>
        runRules(SECURITY_TXT, scanWith(probe)).map((result) => [result.ruleId.replace("technical-security-txt-", ""), result.state]);

    it("report a missing file when neither location has one, with the well-known address", () => {
        const results = runRules(
            SECURITY_TXT,
            scanWith(entries(entry(WELL_KNOWN, "security-txt", "absent"), entry("/security.txt", "security-txt", "absent"))),
        );

        expect(results.map((result) => [result.ruleId, result.severity, result.values])).toStrictEqual([
            ["technical-security-txt-missing", "low", { url: `${ORIGIN}${WELL_KNOWN}` }],
        ]);
    });

    it("are ok for a file with a contact and an expiry date in the future, at either location", () => {
        expect(states(found({ contact: "present", expires: "valid" }))).toStrictEqual([["ok", "ok"]]);
        expect(runRules(SECURITY_TXT, scanWith(found({ contact: "present", expires: "valid" }, "/security.txt")))[0]?.values).toStrictEqual({
            url: `${ORIGIN}/security.txt`,
        });
    });

    it("report a missing contact, a missing expiry date and an expired one as three separate hints", () => {
        expect(states(found({ contact: "missing", expires: "valid" }))).toStrictEqual([["contact-missing", "found"]]);
        expect(states(found({ contact: "present", expires: "missing" }))).toStrictEqual([["expires-missing", "found"]]);
        expect(states(found({ contact: "present", expires: "passed" }))).toStrictEqual([["expired", "found"]]);
        expect(states(found({ contact: "missing", expires: "passed" }))).toStrictEqual([
            ["contact-missing", "found"],
            ["expired", "found"],
        ]);
    });

    it("decide on the fields they saw: a field the cut file did not show is neither a finding nor a gap, and the file is not called ok", () => {
        expect(states(found({ contact: "present", expires: "unknown" }))).toStrictEqual([]);
        expect(states(found({ contact: "unknown", expires: "valid" }))).toStrictEqual([]);
        expect(states(found({ contact: "unknown", expires: "unknown" }))).toStrictEqual([]);
        expect(states(found({ contact: "missing", expires: "unknown" }))).toStrictEqual([["contact-missing", "found"]]);
    });

    it("do not call a file missing that redirected or was refused: not tested, on the first rule only", () => {
        const redirected = entries(entry(WELL_KNOWN, "security-txt", "not-tested", { reason: "redirect-not-followed" }));

        expect(states(redirected)).toStrictEqual([["missing", "not-tested"]]);
        expect(runRules(SECURITY_TXT, scanWith(redirected))[0]?.values).toMatchObject({
            addresses: `${ORIGIN}${WELL_KNOWN}\n${ORIGIN}/security.txt`,
            reason: "redirect-not-followed",
        });
        expect(states(entries(entry(WELL_KNOWN, "security-txt", "not-tested", { reason: "access-refused" })))).toStrictEqual([["missing", "not-tested"]]);
    });

    it("name both locations when the legacy one was refused after the well-known one had no file", () => {
        const probe = entries(entry(WELL_KNOWN, "security-txt", "absent"), entry("/security.txt", "security-txt", "not-tested", { reason: "rate-limited" }));

        expect(runRules(SECURITY_TXT, scanWith(probe)).map((result) => [result.state, result.values["addresses"]])).toStrictEqual([
            ["not-tested", `${ORIGIN}${WELL_KNOWN}\n${ORIGIN}/security.txt`],
        ]);
    });

    it("carry the row `not tested` for a check that did not probe, once", () => {
        expect(states(undefined)).toStrictEqual([["missing", "not-tested"]]);
        expect(runRules(SECURITY_TXT, scanWith(undefined))[0]?.values).toMatchObject({ reason: "not-verified" });
        expect(states({ reason: "start-page" })).toStrictEqual([["missing", "not-tested"]]);
    });

    it("have a complete catalog and, but for the ok one, a fix recipe", () => {
        for (const rule of SECURITY_TXT) {
            expect(catalogProblems(rule, [{ url: `${ORIGIN}${WELL_KNOWN}` }]), rule.id).toStrictEqual([]);
            expect(rule.fix === undefined, rule.id).toBe(rule.severity === "ok");
            expect(rule.basis.map((basis) => basis.kind)).toStrictEqual(["guidance"]);
        }
    });
});

describe("the service's reading of the probe's rows", () => {
    const rule = (name: string) => `technical-${name}`;

    it("lists the engine's rules: the two families, by the rules' ids", () => {
        expect(PROBE_FAMILIES.map((family) => [...family].sort())).toStrictEqual([
            EXPOSED.map((entryRule) => entryRule.id).sort(),
            SECURITY_TXT.map((entryRule) => entryRule.id).sort(),
        ]);
    });

    it("keeps an earlier finding only for the addresses a row names as not judged", () => {
        const untested = untestedProbe([
            { addresses: [`${ORIGIN}/.git/HEAD`, `${ORIGIN}/backup.zip`], ruleId: rule("exposed-repository"), state: "not-tested" },
        ]);
        const before = [
            { key: `${rule("exposed-repository")}|${ORIGIN}/.git/HEAD`, ruleId: rule("exposed-repository") },
            { key: `${rule("exposed-repository")}|${ORIGIN}/.svn/entries`, ruleId: rule("exposed-repository") },
            { key: `${rule("exposed-backup-file")}|${ORIGIN}/backup.zip`, ruleId: rule("exposed-backup-file") },
            { key: `${rule("exposed-config-file")}|${ORIGIN}/.env`, ruleId: rule("exposed-config-file") },
            { key: "seo-title-missing|https://example.test/", ruleId: "seo-title-missing" },
        ];

        expect(untested.rules.size).toBe(0);
        expect([...unreadProbeKeys(before, untested)]).toStrictEqual([before[0]?.key, before[2]?.key]);
    });

    it("keeps the whole family for a row that names no address (the probe did not run), and nothing for a row that is not applicable or of another rule", () => {
        expect([...untestedProbe([{ ruleId: rule("exposed-repository"), state: "not-tested" }]).rules].sort()).toStrictEqual(
            EXPOSED.map((entryRule) => entryRule.id).sort(),
        );
        expect(untestedProbe([{ ruleId: rule("security-txt-missing"), state: "not-tested" }]).rules.has(rule("security-txt-ok"))).toBe(true);
        expect(untestedProbe([{ ruleId: rule("exposed-repository"), state: "not-applicable" }])).toStrictEqual({ addresses: new Set(), rules: new Set() });
        expect(untestedProbe([{ ruleId: "seo-title-missing", state: "not-tested" }])).toStrictEqual({ addresses: new Set(), rules: new Set() });
    });
});
