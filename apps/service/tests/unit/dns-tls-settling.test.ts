import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { report } from "../support/report";

/**
 * What a check makes of an earlier finding about the domain's DNS records or the start page's handshake, through `runs.finish` and the real settling. The rules of one lookup or one
 * handshake share a single "not tested" row, so a check that could not read it must keep the findings of every rule of the family, not only of the one that says so.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";

let current: ReturnType<typeof harness> | undefined;

const harness = () => lunoraTest(schema, { functions: { "runs:finish": runs.finish } as never, shardKey: ORG }).withIdentity(owner);

afterEach(() => current?.close());

const reportOf = (found: string[], notTested: { reasonCode: string; ruleId: string; state?: string }[] = []): string =>
    JSON.stringify({
        ...report({ findings: found.map((ruleId) => ({ observation: `Beobachtung zu ${ruleId}.`, ruleId })) }),
        notTested: notTested.map((row, index) => ({ group: "technical", id: `NT${index + 1}`, reason: "…", state: "not-tested", title: "…", ...row })),
        rulesVersion: 50,
    });

const pages = { attempted: [`https://${HOST}/`], judged: [`https://${HOST}/`], known: 1, read: [`https://${HOST}/`], source: "sitemap" as const, truncated: false };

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

const open = async (before: string[], next: string[], notTested: { reasonCode: string; ruleId: string; state?: string }[]) => {
    const { siteId, t } = await setup();

    await finishRun(t, siteId as never, reportOf(before));

    return finishRun(t, siteId as never, reportOf(next, notTested));
};

const FAILED = "lookup-failed";

describe("a finding about the domain's records or the start page's handshake", () => {
    it("is closed as fixed by a check that judged it and found nothing", async () => {
        const next = await open(["technical-tls-rpt-missing", "technical-dnssec-algorithm-legacy", "technical-certificate-algorithm-weak"], [], []);

        expect(next?.findings).toEqual([]);
        expect(next?.diff?.fixed).toHaveLength(3);
    });

    it("stays open for the TLS-RPT record when the MTA-STS lookup, which says the gap for both, gave no answer", async () => {
        const next = await open(["technical-tls-rpt-missing"], [], [{ reasonCode: FAILED, ruleId: "technical-mta-sts-missing" }]);

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual(["technical-tls-rpt-missing"]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("stays open for every DNSSEC rule when the check did not ask for the DS record (a free check's row)", async () => {
        const next = await open(["technical-dnssec-algorithm-legacy", "technical-dnssec-missing"], [], [{ reasonCode: "not-in-free-check", ruleId: "technical-dnssec-missing" }]);

        expect(next?.findings.map((finding) => finding.ruleId).sort()).toEqual(["technical-dnssec-algorithm-legacy", "technical-dnssec-missing"]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("stays open for the DNSSEC algorithm when the DS lookup gave no answer", async () => {
        const next = await open(["technical-dnssec-algorithm-legacy"], [], [{ reasonCode: FAILED, ruleId: "technical-dnssec-missing" }]);

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual(["technical-dnssec-algorithm-legacy"]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("stays open for the TLS version and the certificate algorithms when the start page was not read", async () => {
        const next = await open(["technical-tls13-not-offered", "technical-certificate-algorithm-weak", "technical-pq-key-exchange-missing"], [], [{ reasonCode: "start-page", ruleId: "technical-tls-modern" }]);

        expect(next?.findings.map((finding) => finding.ruleId).sort()).toEqual(["technical-certificate-algorithm-weak", "technical-pq-key-exchange-missing", "technical-tls13-not-offered"]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("stays open for the certificate algorithms when the chain could not be read, which the certificate rule says itself", async () => {
        const next = await open(["technical-certificate-algorithm-weak"], [], [{ reasonCode: "unknown", ruleId: "technical-certificate-algorithm-weak" }]);

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual(["technical-certificate-algorithm-weak"]);
    });

    it("stays open for the key exchange group when the server now answers with TLS 1.2, where there is no group to judge", async () => {
        const next = await open(["technical-pq-key-exchange-missing"], ["technical-tls13-not-offered"], []);

        expect(next?.findings.map((finding) => finding.ruleId).sort()).toEqual(["technical-pq-key-exchange-missing", "technical-tls13-not-offered"]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it.each(["group-unknown", "hybrid-not-offered"])("stays open for the key exchange group when the check could not judge it (%s), a \"not applicable\" row that does not make the run partial", async (reasonCode) => {
        const next = await open(["technical-pq-key-exchange-missing", "technical-certificate-algorithm-weak"], [], [{ reasonCode, ruleId: "technical-pq-key-exchange-missing", state: "not-applicable" }]);

        // The certificate rule was judged and found nothing: it closes. The group rule was not judged: it stays.
        expect(next?.findings.map((finding) => finding.ruleId)).toEqual(["technical-pq-key-exchange-missing"]);
        expect(next?.diff?.fixed).toHaveLength(1);
        expect(next?.state).toBe("complete");
    });

    it("closes the key exchange finding when the group was judged and is hybrid now", async () => {
        const next = await open(["technical-pq-key-exchange-missing"], [], []);

        expect(next?.findings).toEqual([]);
        expect(next?.diff?.fixed).toHaveLength(1);
    });

    it("stays open for the MTA-STS and TLS-RPT records when the MX lookup failed and the imprint does not settle whether the domain has mail (the SPF rule says that gap)", async () => {
        const next = await open(["technical-mta-sts-missing", "technical-tls-rpt-missing"], [], [{ reasonCode: FAILED, ruleId: "technical-spf-missing" }]);

        expect(next?.findings.map((finding) => finding.ruleId).sort()).toEqual(["technical-mta-sts-missing", "technical-tls-rpt-missing"]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("stays open for the MTA-STS and TLS-RPT records when the MX lookup failed and the imprint names an address on the domain (the MTA-STS rule says that gap)", async () => {
        const next = await open(["technical-mta-sts-missing", "technical-tls-rpt-missing"], [], [{ reasonCode: FAILED, ruleId: "technical-mta-sts-missing" }]);

        expect(next?.findings.map((finding) => finding.ruleId).sort()).toEqual(["technical-mta-sts-missing", "technical-tls-rpt-missing"]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("does not keep a finding of a rule outside the family: another lookup that failed leaves the DNS and TLS findings to close", async () => {
        const next = await open(["technical-dnssec-missing", "technical-certificate-algorithm-weak"], [], [{ reasonCode: FAILED, ruleId: "technical-spf-missing" }]);

        expect(next?.findings).toEqual([]);
        expect(next?.diff?.fixed).toHaveLength(2);
    });
});
