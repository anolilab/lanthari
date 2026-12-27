import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import { probeAddress, untestedProbe } from "../../lunora/lib/findings";
import { classify, EXPOSED_FILES } from "../../../../src/lib/site-check/probe/exposed-files";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { report } from "../support/report";

/**
 * What a check makes of an earlier finding about an exposed file, through `runs.finish` and the real settling. A path the check judged and found closed (the fix the report recommends
 * makes it answer 403 or 404) closes its finding. A path it could not judge (a firewall, a rate limit, a server error) keeps it, by the address the row names, and a check whose
 * probe did not run keeps every finding of the probe's rules.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const ENV = `https://${HOST}/.env`;
const GIT = `https://${HOST}/.git/HEAD`;
const CONFIG = "technical-exposed-config-file";
const REPOSITORY = "technical-exposed-repository";
const SECURITY_TXT = "technical-security-txt-missing";
const CONTACT = "technical-security-txt-contact-missing";
const WELL_KNOWN = `https://${HOST}/.well-known/security.txt`;
const LEGACY = `https://${HOST}/security.txt`;

let current: ReturnType<typeof harness> | undefined;

const harness = () => lunoraTest(schema, { functions: { "runs:finish": runs.finish } as never, shardKey: ORG }).withIdentity(owner);

afterEach(() => current?.close());

interface Row {
    addresses?: string[];
    reasonCode: string;
    ruleId: string;
}

/** A report in the engine's JSON shape: findings that name an address, and the "not tested" rows of the probe. */
const reportOf = (findings: { address: string; ruleId: string }[], rows: Row[] = []): string =>
    JSON.stringify({
        ...report({ findings: findings.map(({ address, ruleId }) => ({ observation: `Unter \`${address}\` ist eine Datei abrufbar.`, ruleId, severity: "high" })) }),
        notTested: rows.map((row, index) => ({ ...row, group: "technical", id: `NT${index + 1}`, reason: "…", state: "not-tested", title: "…" })),
        rulesVersion: 44,
    });

const pages = {
    attempted: [`https://${HOST}/`],
    judged: [`https://${HOST}/`],
    known: 1,
    read: [`https://${HOST}/`],
    source: "sitemap" as const,
    truncated: false,
};

const finishRun = async (t: NonNullable<typeof current>, siteId: never, body: string) => {
    const runId = await t.run((ctx) => ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: ctx.now, state: "running", trigger: "manual" }));

    await t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, pages, report: body, runId }));

    return t.run((ctx) => ctx.db.get("runs", runId));
};

const setup = async () => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = (await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" })) as never;

    return { siteId, t };
};

const both = [
    { address: ENV, ruleId: CONFIG },
    { address: GIT, ruleId: REPOSITORY },
];

describe("a finding about an exposed file", () => {
    it("is closed as fixed by a check that judged the path and found it closed: no finding and no row", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(both));

        const next = await finishRun(t, siteId as never, reportOf([]));

        expect(next?.findings).toEqual([]);
        expect(next?.diff?.fixed).toHaveLength(2);
    });

    it("is closed when the path now answers 403 or 404, as the engine's own classifier judges them", async () => {
        const env = EXPOSED_FILES.find((file) => file.path === "/.env");
        const answered = (status: number) => classify(env as never, { bytes: Buffer.from("Forbidden"), headers: { "content-type": "text/plain" }, status, truncated: false }, Date.now());

        // The engine says "absent" for both, which is no finding and no row in the report.
        expect([answered(403).outcome, answered(404).outcome]).toStrictEqual(["absent", "absent"]);

        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(both));

        const next = await finishRun(t, siteId as never, reportOf([]));

        expect(next?.diff?.fixed).toHaveLength(2);
    });

    it("stays open for exactly the addresses a row says could not be judged, and closes the others", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(both));

        const next = await finishRun(t, siteId as never, reportOf([], [{ addresses: [GIT], reasonCode: "rate-limited", ruleId: REPOSITORY }]));

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([REPOSITORY]);
        expect(next?.diff?.fixed).toHaveLength(1);
        expect(next?.diff?.carried).toBe(1);
    });

    it("stays open, all of the probe's rules, when the check did not probe: a row without addresses (not verified, no time, another host)", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(both));

        for (const reasonCode of ["not-verified", "deadline", "other-host", "start-page"]) {
            const next = await finishRun(t, siteId as never, reportOf([], [{ reasonCode, ruleId: REPOSITORY }]));

            expect(next?.findings.map((finding) => finding.ruleId).sort(), reasonCode).toEqual([CONFIG, REPOSITORY]);
            expect(next?.diff?.fixed, reasonCode).toEqual([]);
        }
    });

    it("does not keep a finding of the other family: a security.txt that could not be judged leaves the exposed files to close", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf([...both, { address: `https://${HOST}/.well-known/security.txt`, ruleId: SECURITY_TXT }]));

        const next = await finishRun(t, siteId as never, reportOf([], [{ addresses: [`https://${HOST}/.well-known/security.txt`], reasonCode: "redirect-not-followed", ruleId: SECURITY_TXT }]));

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([SECURITY_TXT]);
        expect(next?.diff?.fixed).toHaveLength(2);
    });

    it("an other-host row does not make the report an answer for another website: the findings of every other rule are settled as ever", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf([{ address: ENV, ruleId: CONFIG }, { address: "https://kunde.example.de/", ruleId: "seo-title-missing" }]));

        const next = await finishRun(t, siteId as never, reportOf([], [{ reasonCode: "other-host", ruleId: REPOSITORY }]));

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([CONFIG]);
        expect(next?.diff?.fixed).toHaveLength(1);
    });
});

describe("a finding about a security.txt that the check did not read", () => {
    it("stays open when the well-known address could not be judged and the legacy one was therefore not asked", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf([{ address: LEGACY, ruleId: CONTACT }]));

        const next = await finishRun(t, siteId as never, reportOf([], [{ addresses: [WELL_KNOWN, LEGACY], reasonCode: "rate-limited", ruleId: SECURITY_TXT }]));

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([CONTACT]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("stays open when the legacy address could not be judged after the well-known one had no file, whether the finding is about either", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf([{ address: WELL_KNOWN, ruleId: SECURITY_TXT }, { address: LEGACY, ruleId: CONTACT }]));

        const next = await finishRun(t, siteId as never, reportOf([], [{ addresses: [WELL_KNOWN, LEGACY], reasonCode: "rate-limited", ruleId: SECURITY_TXT }]));

        expect(next?.findings.map((finding) => finding.ruleId).sort()).toEqual([CONTACT, SECURITY_TXT]);
        expect(next?.diff?.fixed).toEqual([]);
    });
});

describe("a finding of one host (with or without www) read again on the other", () => {
    const WWW = `https://www.${HOST}`;
    const APEX = `https://${HOST}`;

    it.each([
        ["www to the apex", `${WWW}/.env`, `${APEX}/.env`],
        ["the apex to www", `${APEX}/.env`, `${WWW}/.env`],
    ])("stays open when the file could not be judged after the check moved from %s", async (_name, before, after) => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf([{ address: before, ruleId: CONFIG }]));

        const next = await finishRun(t, siteId as never, reportOf([], [{ addresses: [after], reasonCode: "rate-limited", ruleId: REPOSITORY }]));

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([CONFIG]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("closes when the file was judged on the other host, and still tells another path's address apart", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf([{ address: `${WWW}/.env`, ruleId: CONFIG }, { address: `${WWW}/.git/HEAD`, ruleId: REPOSITORY }]));

        const next = await finishRun(t, siteId as never, reportOf([], [{ addresses: [`${APEX}/.git/HEAD`], reasonCode: "rate-limited", ruleId: REPOSITORY }]));

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([REPOSITORY]);
        expect(next?.diff?.fixed).toHaveLength(1);
    });
});

describe("the triage state of a finding about an exposed file", () => {
    const stateOf = async (t: NonNullable<typeof current>, siteId: never, anchor: string) =>
        t.run((ctx) => ctx.db.query("finding_states").withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId)).collect().then((rows) => rows.find((row) => row.anchor === anchor)));

    const triage = async (t: NonNullable<typeof current>, siteId: never, address: string, ruleId: string) => {
        await t.run((ctx) => ctx.db.insert("finding_states", { actorId: "u1", anchor: `${ruleId}|${address}`, createdAt: ctx.now, organizationId: ORG, ruleId, siteId, status: "open", updatedAt: ctx.now }));
    };

    it("is fixed and verified when the check judged the address closed, though another address of its family could not be read (the row sits on the same rule)", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(both));
        await triage(t, siteId as never, GIT, REPOSITORY);
        await finishRun(t, siteId as never, reportOf([{ address: ENV, ruleId: CONFIG }], [{ addresses: [`https://${HOST}/backup.zip`], reasonCode: "rate-limited", ruleId: REPOSITORY }]));

        expect(await stateOf(t, siteId as never, `${REPOSITORY}|${GIT}`)).toMatchObject({ status: "fixed", verifiedAt: expect.any(Number) });
    });

    it("stays open when the check could not read its address, while one it judged closed is fixed", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(both));
        await triage(t, siteId as never, ENV, CONFIG);
        await triage(t, siteId as never, GIT, REPOSITORY);
        await finishRun(t, siteId as never, reportOf([], [{ addresses: [ENV], reasonCode: "challenge-page", ruleId: REPOSITORY }]));

        expect(await stateOf(t, siteId as never, `${CONFIG}|${ENV}`)).toMatchObject({ status: "open" });
        expect(await stateOf(t, siteId as never, `${REPOSITORY}|${GIT}`)).toMatchObject({ status: "fixed" });
    });

    it("stays open for a finding about a security.txt that was not read, and for one found again after the check moved from www", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf([{ address: LEGACY, ruleId: CONTACT }, { address: `https://www.${HOST}/.env`, ruleId: CONFIG }]));
        await triage(t, siteId as never, LEGACY, CONTACT);
        await triage(t, siteId as never, `https://www.${HOST}/.env`, CONFIG);
        await finishRun(t, siteId as never, reportOf([], [{ addresses: [WELL_KNOWN, LEGACY], reasonCode: "rate-limited", ruleId: SECURITY_TXT }, { addresses: [ENV], reasonCode: "rate-limited", ruleId: REPOSITORY }]));

        expect(await stateOf(t, siteId as never, `${CONTACT}|${LEGACY}`)).toMatchObject({ status: "open" });
        expect(await stateOf(t, siteId as never, `${CONFIG}|https://www.${HOST}/.env`)).toMatchObject({ status: "open" });
    });
});

describe("the address of a probe finding, as the service compares it", () => {
    const same = (a: string, b: string) => probeAddress(a) === probeAddress(b);

    it("is the same file whatever the scheme, the port or a leading www", () => {
        expect(same("http://kunde.example.de/.env", "https://kunde.example.de/.env")).toBe(true);
        expect(same("https://kunde.example.de:8443/.env", "https://kunde.example.de/.env")).toBe(true);
        expect(same("https://www.kunde.example.de/.env", "http://kunde.example.de:8080/.env")).toBe(true);
        expect(same("https://KUNDE.example.de/.env", "https://kunde.example.de/.env")).toBe(true);
    });

    it("tells another host, another path and another case of the path apart", () => {
        expect(same("https://evil.kunde.example.de/.env", "https://kunde.example.de/.env")).toBe(false);
        expect(same("https://kunde.example.de/.env/", "https://kunde.example.de/.env")).toBe(false);
        expect(same("https://www.www.kunde.example.de/.env", "https://kunde.example.de/.env")).toBe(false);
        expect(same("https://kunde.example.de/.ENV", "https://kunde.example.de/.env")).toBe(false);
    });

    it("keeps a finding open that the next check could not read after the site moved from http to https, or to another port", async () => {
        for (const [before, after] of [
            [`http://${HOST}/.env`, `https://${HOST}/.env`],
            [`https://${HOST}:8443/.env`, `https://${HOST}/.env`],
        ] as const) {
            const { siteId, t } = await setup();

            await finishRun(t, siteId as never, reportOf([{ address: before, ruleId: CONFIG }]));

            const next = await finishRun(t, siteId as never, reportOf([], [{ addresses: [after], reasonCode: "rate-limited", ruleId: REPOSITORY }]));

            expect(next?.findings.map((finding) => finding.ruleId), before).toEqual([CONFIG]);
            expect(next?.diff?.fixed, before).toEqual([]);
            current?.close();
        }
    });
});

describe("a probe row without addresses", () => {
    it("is the probe that did not run: an empty list carries every finding of the family, as a missing one does", () => {
        expect([...untestedProbe([{ addresses: [], ruleId: REPOSITORY, state: "not-tested" }]).rules].sort()).toEqual(
            ["technical-exposed-backup-file", "technical-exposed-config-file", "technical-exposed-directory-listing", "technical-exposed-repository"].sort(),
        );
        expect(untestedProbe([{ addresses: [], ruleId: REPOSITORY, state: "not-tested" }]).addresses.size).toBe(0);
    });
});

describe("the triage state of a finding across three checks", () => {
    const stateOf = async (t: NonNullable<typeof current>, siteId: never, anchor: string) =>
        t.run((ctx) => ctx.db.query("finding_states").withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId)).collect().then((rows) => rows.find((row) => row.anchor === anchor)));
    const SVN = `https://${HOST}/.svn/entries`;
    const triageOpen = (t: NonNullable<typeof current>, siteId: never, anchor: string, ruleId: string) =>
        t.run((ctx) => ctx.db.insert("finding_states", { actorId: "u1", anchor, createdAt: ctx.now, organizationId: ORG, ruleId, siteId, status: "open", updatedAt: ctx.now }));

    it.each([
        ["a check that did not probe", [{ reasonCode: "deadline", ruleId: REPOSITORY }]],
        ["a check that led to another host", [{ reasonCode: "other-host", ruleId: REPOSITORY }]],
        ["a check that rate-limited the address", [{ addresses: [GIT], reasonCode: "rate-limited", ruleId: REPOSITORY }]],
    ])("is not verified as fixed by %s, after an earlier check judged the address closed", async (_name, rows) => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf([{ address: GIT, ruleId: REPOSITORY }, { address: SVN, ruleId: REPOSITORY }]));
        await triageOpen(t, siteId as never, `${REPOSITORY}|${GIT}`, REPOSITORY);
        // The second check judged .git/HEAD closed, but .svn/entries is still found and untriaged, so the state is not proven and stays open.
        await finishRun(t, siteId as never, reportOf([{ address: SVN, ruleId: REPOSITORY }]));

        expect(await stateOf(t, siteId as never, `${REPOSITORY}|${GIT}`)).toMatchObject({ status: "open" });

        await finishRun(t, siteId as never, reportOf([], rows));

        expect(await stateOf(t, siteId as never, `${REPOSITORY}|${GIT}`)).toMatchObject({ status: "open" });
        expect((await stateOf(t, siteId as never, `${REPOSITORY}|${GIT}`))?.verifiedAt ?? undefined).toBeUndefined();
    });

    it("leaves a rule outside the probe as it is on main: the probe's rows beside it change nothing, its own `not tested` row keeps its state unverified", async () => {
        const { siteId, t } = await setup();
        const FORM = "legal-form-privacy-notice-missing";
        const formAnchor = `${FORM}|https://${HOST}/kontakt`;

        await finishRun(t, siteId as never, reportOf([{ address: `https://${HOST}/kontakt`, ruleId: FORM }]));
        await triageOpen(t, siteId as never, formAnchor, FORM);
        await finishRun(t, siteId as never, reportOf([], [{ reasonCode: "form-not-in-source", ruleId: FORM }, { reasonCode: "deadline", ruleId: REPOSITORY }]));

        expect(await stateOf(t, siteId as never, formAnchor)).toMatchObject({ status: "open" });

        await finishRun(t, siteId as never, reportOf([], [{ reasonCode: "deadline", ruleId: REPOSITORY }]));

        expect(await stateOf(t, siteId as never, formAnchor)).toMatchObject({ status: "fixed", verifiedAt: expect.any(Number) });
    });
});
