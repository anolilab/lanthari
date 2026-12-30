import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resultMail } from "../../lunora/lib/result-mail";
import { verify } from "../../lunora/lib/signing";
import { handleUnsubscribe, PURPOSE, RESULT_COPY, RESULT_PURPOSE } from "../../lunora/lib/unsubscribe";
import * as resultMails from "../../lunora/result-mails";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { callResultDeliver, callSwitchOffFor, countStub, internal as internalRefs, mailControl, noteHostStub, sentMail } from "../support/internal-shim";
import { report } from "../support/report";

// The owners are read from better-auth, which a unit test has none of.
vi.mock("../../lunora/lib/org-emails", () => ({
    memberEmails: async () => [],
    ownersAndAdmins: async () => ({ emails: ["owner@example.de", "admin@example.de"], locales: { "admin@example.de": "en" }, name: "Org" }),
}));

const ORG = "org_1";
const HOST = "kunde.example.de";
const DAY = 24 * 3_600_000;
const engine = { next: report() as unknown, status: 200 };
const proof = { token: "" };

const network = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        return engine.status === 200 ? Response.json({ ms: 1, report: engine.next }) : new Response("down", { status: engine.status });
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    return url.hostname === HOST && url.pathname === "/"
        ? new Response(`<html><head><meta name="lanthari-verify" content="${proof.token}"></head></html>`, { headers: { "content-type": "text/html" } })
        : new Response("nope", { status: 404 });
}) as typeof fetch;

const PATHS = [
    "activity:recordSystem", "alerts:claim", "alerts:release", "mail:sendEmail", "result_mails:data", "result_mails:switchOff", "runs:execute", "runs:fail", "runs:finish", "runs:runTarget", "runs:scheduled",
    "sites:recordVerification", "sites:reserveCheck", "sites:verificationTarget", "verification:recheck",
];

const harness = () =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", BETTER_AUTH_SECRET: "test-secret", ENGINE_SECRET: "e".repeat(40), ENGINE_URL: "http://engine.test" },
        fetch: network,
        functions: {
            ...Object.fromEntries(
                PATHS.map((path) => {
                    const [namespace, name] = path.split(":") as [string, string];

                    return [path, (internalRefs as unknown as Record<string, Record<string, unknown>>)[namespace]![name]];
                }),
            ),
            "metrics:increment": countStub,
            "referrals:noteHost": noteHostStub,
            "trials:noteHost": noteHostStub,
        } as never,
        queues: ["alertQueue"],
        shardKey: ORG,
    }).withIdentity({ activeOrganizationId: ORG, orgRole: "owner", userId: "u1" });

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

const finding = (ruleId: string, severity = "medium") => ({ observation: `Fund \`${ruleId}\``, ruleId, severity });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    engine.next = report({ findings: [finding("old"), finding("gone")] });
    engine.status = 200;
    sentMail.length = 0;
    mailControl.failAfter = undefined;
    mailControl.failNext = 0;
});

afterEach(() => {
    current?.close();
    vi.useRealTimers();
});

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
        await t.scheduler.advance(1000);
    }
};

const nextRun = async (t: Harness): Promise<void> => {
    vi.setSystemTime(Date.now() + 31 * DAY);
    await t.scheduler.advance(31 * DAY);
    await settle(t);
};

/** A verified site whose first check is done. */
const checkedSite = async (t: Harness, plan = "free") => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    const siteId = await t.mutation(sites.create, { address: HOST, cadence: "monthly", language: "de" });

    proof.token = (await t.query(sites.get, { siteId })).site.verification.token;
    await t.action(verification.check, { siteId });
    await settle(t);

    return siteId;
};

const queue = (t: Harness) => t.queues.sent("alertQueue").map((message) => message.body as { kind: string; organizationId: string; runId: string; siteId: string });

const deliverLast = async (t: Harness) => {
    const { organizationId, runId, siteId } = queue(t).at(-1)!;

    return t.action(callResultDeliver, { organizationId, runId: runId as never, siteId });
};

const withNew = (rulesVersion = 3) => report({ findings: [finding("old"), finding("fresh", "high")], rulesVersion });

describe("when the mail after a check is queued", () => {
    it("not after the first check, and once after each scheduled check, also when nothing changed", async () => {
        const t = (current = harness());

        await checkedSite(t);
        expect(queue(t)).toHaveLength(0);

        await nextRun(t);
        await nextRun(t);
        expect(queue(t).map(({ kind }) => kind)).toEqual(["result", "result"]);
    });

    it("not after a check someone started by hand", async () => {
        const t = (current = harness());
        const siteId = await checkedSite(t);

        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect(queue(t)).toHaveLength(0);
    });

    it("not on a plan with alerts", async () => {
        const t = (current = harness());

        await checkedSite(t, "pro");
        await nextRun(t);

        expect(queue(t)).toHaveLength(0);
    });

    it("not when it was switched off in the settings, and again once it is back on", async () => {
        const t = (current = harness());
        const siteId = await checkedSite(t);

        await t.mutation(sites.update, { resultMail: false, siteId });
        await nextRun(t);
        expect(queue(t)).toHaveLength(0);

        await t.mutation(sites.update, { resultMail: true, siteId });
        await nextRun(t);
        expect(queue(t)).toHaveLength(1);
    });

    it("once when the site starts failing, not for every failed check after it", async () => {
        const t = (current = harness());

        await checkedSite(t);
        engine.status = 503;
        await nextRun(t);
        await nextRun(t);

        expect(queue(t)).toHaveLength(1);
    });
});

describe("what the mail says", () => {
    it("the numbers, the link to the report and a link that switches it off, to each person in their language", async () => {
        const t = (current = harness());
        const siteId = await checkedSite(t);

        engine.next = withNew();
        await nextRun(t);
        expect(await deliverLast(t)).toEqual({ sent: 2 });

        const [german, english] = sentMail;
        const link = /https:\/\/app\.example\/unsubscribe\/result\?\S+/.exec(german?.text ?? "")?.[0] as string;
        const params = new URL(link).searchParams;

        expect(german?.to).toBe("owner@example.de");
        expect(german?.subject).toBe(`${HOST}: 1 neu, 1 nicht mehr zu sehen`);
        expect(german?.text).toContain("1 mit hohem, 1 mit mittlerem und 0 mit niedrigem Schweregrad");
        expect(german?.text).toContain(`https://app.example/sites/${String(siteId)}/runs/${queue(t)[0]!.runId}`);
        expect(german?.headers?.["List-Unsubscribe"]).toBe(`<${link}>`);
        expect(await verify("test-secret", params.get("sig") as string, RESULT_PURPOSE, params.get("o") as string, params.get("s") as string, params.get("e") as string)).toBe(true);
        expect(english?.subject).toBe(`${HOST}: 1 new, 1 no longer seen`);

        const feed = await t.run(async (ctx) => ctx.db.query("saas_activity").collect());

        expect(feed.find((row) => row.action === "alert.sent")).toMatchObject({ meta: { kind: "result", recipients: 2 } });
        expect(JSON.stringify(feed)).not.toContain("@example.de");
    });

    it("no comparison when the rules changed in between", async () => {
        const t = (current = harness());

        await checkedSite(t);
        engine.next = withNew(4);
        await nextRun(t);
        await deliverLast(t);

        expect(sentMail[0]?.subject).toBe(`${HOST}: Die Prüfung ist fertig`);
        expect(sentMail[0]?.text).toContain("Das Regelwerk hat sich seit der Prüfung davor geändert.");
        expect(sentMail[0]?.text).not.toContain("neu,");
    });

    it("that the check failed, with the link to the site", async () => {
        const t = (current = harness());
        const siteId = await checkedSite(t);

        engine.status = 503;
        await nextRun(t);
        await deliverLast(t);

        expect(sentMail[0]?.subject).toBe(`${HOST}: Die Prüfung ist fehlgeschlagen`);
        expect(sentMail[0]?.text).toContain(`https://app.example/sites/${String(siteId)}\n`);
    });

    it("nothing about the paid plans: it must not turn into advertising", () => {
        for (const locale of ["de", "en"] as const) {
            const mail = resultMail({ change: { fixed: 0, fresh: 1, freshOnFirstRead: 1 }, counts: { high: 0, low: 0, medium: 1 }, locale, reportUrl: "https://x.test/r", siteName: "x.test", unsubscribeUrl: "https://x.test/u" });

            expect(`${mail.subject}${mail.text}${mail.html ?? ""}`).not.toMatch(/\bPro\b|Agency|upgrade|Tarif|pricing/iu);
        }
    });
});

describe("sending", () => {
    it("a redelivered message sends nothing twice, and one that sent nothing is sent by the retry", async () => {
        const t = (current = harness());

        await checkedSite(t);
        await nextRun(t);
        mailControl.failNext = 1;
        await expect(deliverLast(t)).rejects.toThrow("the mail service is down");
        expect(await deliverLast(t)).toEqual({ sent: 2 });
        expect(await deliverLast(t)).toEqual({ sent: 0 });
        expect(sentMail).toHaveLength(2);
    });

    it("stops when the plan has alerts by the time it is sent, or it was switched off", async () => {
        const t = (current = harness());
        const siteId = await checkedSite(t);

        await nextRun(t);
        await t.run((ctx) => ctx.runMutation(resultMails.switchOff, { organizationId: ORG, siteId }));
        expect(await deliverLast(t)).toEqual({ sent: 0 });

        await t.mutation(sites.update, { resultMail: true, siteId });
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 5, organizationId: ORG, plan: "pro" }));
        expect(await deliverLast(t)).toEqual({ sent: 0 });
    });
});

describe("the link that switches it off", () => {
    it("works for a person who is still an owner or admin, and not for one who has left", async () => {
        const t = (current = harness());
        const siteId = await checkedSite(t);
        const setting = async () => (await t.query(sites.get, { siteId })).site.resultMail;

        expect(await t.action(callSwitchOffFor, { email: "left@example.de", organizationId: ORG, siteId: String(siteId) })).toBe(false);
        expect(await setting()).toBeUndefined();

        expect(await t.action(callSwitchOffFor, { email: "admin@example.de", organizationId: ORG, siteId: String(siteId) })).toBe(true);
        expect(await setting()).toBe(false);
    });

    it("asks first, then switches off, and a link of an alert mail does not open it", async () => {
        const { unsubscribeUrl } = await import("../../lunora/lib/unsubscribe");
        const remove = vi.fn(async () => true);
        const deps = { copy: RESULT_COPY, purpose: RESULT_PURPOSE, remove, secret: "s" };
        const link = { e: "a@example.de", l: "de", o: ORG, s: "site1" } as const;
        const url = await unsubscribeUrl("s", "https://app.example", RESULT_PURPOSE, link);

        expect(await (await handleUnsubscribe(new Request(url), deps)).text()).toContain("für alle Inhaber und Admins");
        expect(remove).not.toHaveBeenCalled();

        await handleUnsubscribe(new Request(url, { body: new URL(url).searchParams.toString(), method: "POST" }), deps);
        expect(remove).toHaveBeenCalledWith(ORG, "site1", "a@example.de");

        const alert = (await unsubscribeUrl("s", "https://app.example", PURPOSE, link)).replace("/unsubscribe?", "/unsubscribe/result?");

        expect((await handleUnsubscribe(new Request(alert), deps)).status).toBe(400);
    });
});
