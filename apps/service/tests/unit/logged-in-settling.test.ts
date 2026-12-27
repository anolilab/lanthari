import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import { LOGIN_JUDGED_RULES } from "../../lunora/lib/findings";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { report } from "../support/report";

/**
 * What a check shows of the pages behind a login, through `runs.finish` and the real settling: a finding stays open while the login does
 * not work, is closed only by a check that logged in and read its page again, and is never closed because the page is not in the sitemap.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const PAGE = `https://${HOST}/konto`;
const VIOLATION = "a11y-logged-in-violation";
const CANCEL = "shop-cancellation-button-missing";

let current: ReturnType<typeof harness> | undefined;

const harness = () => lunoraTest(schema, { functions: { "runs:finish": runs.finish } as never, shardKey: ORG }).withIdentity(owner);

afterEach(() => current?.close());

interface Options {
    findings?: { observation: string; page?: string; ruleId: string; severity: string }[];
    /** The login did not work: the rules that read the area behind it say so. */
    loginFailed?: string[];
    /** What the login step judged: the pages read after a login that worked. */
    judged?: string[];
}

/** A report in the engine's JSON shape, with the pages of its findings and the not-tested reasons the login rules give. */
const reportOf = (options: Options): string => {
    const base = report({ findings: (options.findings ?? []).map(({ observation, ruleId, severity }) => ({ observation, ruleId, severity })) });
    const withPages = {
        ...base,
        findings: base.findings.map((finding, index) => ({ ...finding, ...(options.findings?.[index]?.page === undefined ? {} : { page: options.findings[index]?.page }) })),
        notTested: (options.loginFailed ?? []).map((ruleId, index) => ({ group: "shop", id: `L${index}`, reason: "Anmeldung fehlgeschlagen", reasonCode: "login-failed", ruleId, state: "not-tested", title: "…" })),
        rulesVersion: 18,
    };

    return JSON.stringify(withPages);
};

/** The engine's page list: a whole sitemap that does not list the page behind the login, as no sitemap does. */
const pagesOf = (options: Options) => {
    return {
        attempted: [`https://${HOST}/`],
        judged: [`https://${HOST}/`],
        known: 1,
        read: [`https://${HOST}/`],
        ruleJudged: Object.fromEntries([...LOGIN_JUDGED_RULES].map((ruleId) => [ruleId, options.judged ?? []])),
        source: "sitemap" as const,
        truncated: false,
    };
};

const finishRun = async (t: NonNullable<typeof current>, siteId: never, options: Options) => {
    const runId = await t.run((ctx) => ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: ctx.now, state: "running", trigger: "manual" }));

    await t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, pages: pagesOf(options), report: reportOf(options), runId }));

    return t.run((ctx) => ctx.db.get("runs", runId));
};

/** The stored login of a site: what `site-logins.store` writes, with the pages the owner listed. */
const storeLogin = (t: NonNullable<typeof current>, siteId: never, paths: string[], lastResult?: "ok" | "wrong-credentials") =>
    t.run((ctx) =>
        ctx.db.insert("site_logins", {
            createdBy: "u1",
            loginUrl: `https://${HOST}/anmelden`,
            maskedUsername: "t***@kunde.example.de",
            organizationId: ORG,
            paths,
            sealed: "sealed",
            siteId,
            successCheck: { kind: "url-prefix", value: "/konto" },
            updatedAt: ctx.now,
            ...(lastResult === undefined ? {} : { lastResult }),
        }),
    );

/** A site with a stored login that lists `/konto` (and `/konto/bestellungen`). */
const setup = async () => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = (await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" })) as never;

    const loginId = await storeLogin(t, siteId, ["/konto", "/konto/bestellungen"]);

    return { loginId, siteId, t };
};

const found = { observation: `Hinter dem Login: Regel \`image-alt\` auf \`${PAGE}\` bei \`img\`.`, page: PAGE, ruleId: VIOLATION, severity: "high" };

describe("a finding behind the login", () => {
    it("stays open when the next check's login fails, though the page is in no sitemap, and is carried over unchanged", async () => {
        const { siteId, t } = await setup();
        const first = await finishRun(t, siteId, { findings: [found], judged: [PAGE] });

        expect(first?.findings.map((finding) => finding.ruleId)).toEqual([VIOLATION]);

        const second = await finishRun(t, siteId, { judged: [], loginFailed: ["a11y-logged-in-not-checked"] });

        expect(second?.findings.map((finding) => [finding.ruleId, finding.page])).toEqual([[VIOLATION, PAGE]]);
        expect(second?.diff?.fixed).toEqual([]);
        expect(second?.diff?.carried).toBe(1);
        expect(second?.state).toBe("partial");
    });

    it("stays open when the login is skipped (nothing judged, nothing said), too", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId, { findings: [found], judged: [PAGE] });

        const second = await finishRun(t, siteId, { judged: [] });

        expect(second?.findings.map((finding) => finding.ruleId)).toEqual([VIOLATION]);
        expect(second?.diff?.fixed).toEqual([]);
    });

    it("is closed as fixed only by a check that logged in and read the page again, and is gone", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId, { findings: [found], judged: [PAGE] });

        const fixed = await finishRun(t, siteId, { judged: [PAGE] });

        expect(fixed?.findings).toEqual([]);
        expect(fixed?.diff?.fixed).toHaveLength(1);
    });

    it("is closed when the site has no stored login any more, whatever the check could read", async () => {
        const { loginId, siteId, t } = await setup();

        await finishRun(t, siteId, { findings: [found], judged: [PAGE] });
        await t.run((ctx) => ctx.db.delete("site_logins", loginId));

        const next = await finishRun(t, siteId, { judged: [] });

        expect(next?.findings).toEqual([]);
        expect(next?.diff?.fixed).toHaveLength(1);
        expect(next?.diff?.carried).toBeUndefined();
    });

    it("is closed when its path is no longer in the login's list, and a finding on a path still listed stays", async () => {
        const { loginId, siteId, t } = await setup();
        const orders = { ...found, observation: "Hinter dem Login: Regel `label` auf der Bestellseite.", page: `https://${HOST}/konto/bestellungen` };

        await finishRun(t, siteId, { findings: [found, orders], judged: [PAGE, orders.page] });
        await t.run((ctx) => ctx.db.patch("site_logins", loginId, { paths: ["/konto/bestellungen"] }));

        const next = await finishRun(t, siteId, { judged: [] });

        expect(next?.findings.map((finding) => finding.page)).toEqual([orders.page]);
        expect(next?.diff?.fixed).toHaveLength(1);
        expect(next?.diff?.carried).toBe(1);
    });

    it("stays while a login is still stored but did not work in this check (failed or skipped)", async () => {
        const { loginId, siteId, t } = await setup();

        await finishRun(t, siteId, { findings: [found], judged: [PAGE] });
        await t.run((ctx) => ctx.db.patch("site_logins", loginId, { lastResult: "wrong-credentials" }));

        const next = await finishRun(t, siteId, { judged: [], loginFailed: ["a11y-logged-in-not-checked"] });

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([VIOLATION]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("is not closed by a check that read another page behind the login", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId, { findings: [found], judged: [PAGE] });

        const other = await finishRun(t, siteId, { judged: [`https://${HOST}/konto/bestellungen`] });

        expect(other?.findings.map((finding) => finding.ruleId)).toEqual([VIOLATION]);
        expect(other?.diff?.fixed).toEqual([]);
    });
});

describe("a finding about the shop that depends on the login", () => {
    const missing = { observation: "Auf den 4 gelesenen Seiten gibt es keinen Link zum Kündigen.", ruleId: CANCEL, severity: "high" };

    it("is carried over, not closed and not made new, when the next check's login fails and the rule could not be tested", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId, { findings: [missing] });

        const second = await finishRun(t, siteId, { loginFailed: [CANCEL] });

        expect(second?.findings.map((finding) => finding.ruleId)).toEqual([CANCEL]);
        expect(second?.diff?.fixed).toEqual([]);
        expect(second?.diff?.new).toEqual([]);
    });

    it("is closed when a check could test the rule and the finding is gone", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId, { findings: [missing] });

        const second = await finishRun(t, siteId, {});

        expect(second?.findings).toEqual([]);
        expect(second?.diff?.fixed).toHaveLength(1);
    });
});
