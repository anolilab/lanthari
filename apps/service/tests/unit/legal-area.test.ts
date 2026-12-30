import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import { FEED } from "../../lunora/lib/activity-feed";
import { callHttpEngine } from "../../lunora/lib/engine";
import type { Fetch } from "../../lunora/lib/engine";
import { areaOf, areaRulesFor, isFlagOn, LEGAL_AREAS, reportArea, resolveLegalArea, suggestLegalArea } from "../../lunora/lib/legal-area";
import { readLegalAreaFlags } from "../../lunora/lib/legal-area-flags";
import * as privacy from "../../lunora/privacy";
import { readReport } from "../../lunora/lib/report";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/**
 * The legal area of a site: the owner's statement of whose law binds it. It is a setting like the BFSG scope, hidden from customers
 * (and refused) while `LEGAL_AREA_ENABLED` is off, and it reaches the engine only for a site that is not German.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const admin = { ...owner, orgRole: "admin", userId: "u4" };
const member = { ...owner, orgRole: "member", userId: "u2" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };

describe("the area a domain ending suggests", () => {
    it("suggests Austria for .at, Switzerland for .ch and Germany for everything else, and applies nothing", () => {
        expect(suggestLegalArea("kunde.example.at")).toBe("at");
        expect(suggestLegalArea("kunde.example.ch")).toBe("ch");
        expect(suggestLegalArea("kunde.example.de")).toBe("de");
        expect(suggestLegalArea("example.com")).toBe("de");
        expect(suggestLegalArea("example.chat")).toBe("de");
    });

    it("reads a site without an answer as German", () => {
        expect(areaOf({})).toBe("de");
        expect(areaOf({ legalArea: "at" })).toBe("at");
        expect(LEGAL_AREAS).toEqual(["at", "ch", "de"]);
    });

    it("is on only for the value 1, for the switch of the setting and for each country's own rules alike", () => {
        expect([undefined, "", "0", "true", "yes"].some((value) => isFlagOn(value))).toBe(false);
        expect(isFlagOn("1")).toBe(true);
    });

    it("reads the three switches once, as booleans", async () => {
        const flags = (env: Record<string, string>) => readLegalAreaFlags({ env });

        expect(await flags({})).toEqual({ enabled: false, rules: { at: false, ch: false } });
        expect(await flags({ LEGAL_AREA_AT: "1", LEGAL_AREA_CH: "0", LEGAL_AREA_ENABLED: "1" })).toEqual({ enabled: true, rules: { at: true, ch: false } });
    });
});

describe("the countries whose own rules are on", () => {
    it("names the site's own country when its flag is on, and no other", () => {
        expect(areaRulesFor("at", { at: true, ch: false })).toEqual(["at"]);
        expect(areaRulesFor("ch", { at: false, ch: true })).toEqual(["ch"]);
        // A flag of another country changes nothing for this site, so its stored reports do not change with it.
        expect(areaRulesFor("at", { at: false, ch: true })).toEqual([]);
        expect(areaRulesFor("ch", { at: true, ch: false })).toEqual([]);
    });

    it("names none for a German site or one without an area, whatever the flags say", () => {
        expect(areaRulesFor("de", { at: true, ch: true })).toEqual([]);
        expect(areaRulesFor(undefined, { at: true, ch: true })).toEqual([]);
    });
});

describe("what a check asks of the engine for a site", () => {
    const on = { enabled: true, rules: { at: true, ch: true } };

    it("names the stored country, its rules and the EU statement while the switch and the country's flag are on", () => {
        expect(resolveLegalArea({ legalArea: "at" }, on)).toEqual({ area: "at", areaRules: ["at"], euTarget: false });
        expect(resolveLegalArea({ euTarget: true, legalArea: "ch" }, on)).toEqual({ area: "ch", areaRules: ["ch"], euTarget: true });
    });

    it("names nothing for a German site or one with no answer, and ignores the EU statement of a site that is not Swiss", () => {
        expect(resolveLegalArea({}, on)).toEqual({ areaRules: [], euTarget: false });
        expect(resolveLegalArea({ euTarget: true, legalArea: "de" }, on)).toEqual({ areaRules: [], euTarget: false });
        expect(resolveLegalArea({ euTarget: true, legalArea: "at" }, on)).toEqual({ area: "at", areaRules: ["at"], euTarget: false });
    });

    it("keeps the area but not its rules while the country's flag is off, and nothing while the switch is off", () => {
        expect(resolveLegalArea({ euTarget: true, legalArea: "ch" }, { enabled: true, rules: { at: true, ch: false } })).toEqual({ area: "ch", areaRules: [], euTarget: false });
        expect(resolveLegalArea({ euTarget: true, legalArea: "ch" }, { ...on, enabled: false })).toEqual({ areaRules: [], euTarget: false });
    });
});

describe("what a stored report says of its area", () => {
    it("reads the area, the countries and the EU statement as they stand, with no one of them depending on another", () => {
        expect(reportArea({ areaRules: ["ch", "at", "xx"], euTarget: true, legalArea: "ch" })).toEqual({ area: "ch", areaRules: ["at", "ch"], euTarget: true });
        expect(reportArea({ areaRules: ["at"] })).toEqual({ areaRules: ["at"], euTarget: false });
        expect(reportArea({ euTarget: "yes", legalArea: "de" })).toEqual({ areaRules: [], euTarget: false });
        expect(reportArea({ euTarget: true, legalArea: "at" })).toEqual({ area: "at", areaRules: [], euTarget: true });
    });
});

describe("what the engine request says", () => {
    const input = { budget: 60, locale: "de" as const, origin: "https://example.de", pinned: [], rotation: [] };
    const bodyOf = async (extra: { legalArea?: "at" | "ch" | "de" }): Promise<Record<string, unknown>> => {
        let sent: Record<string, unknown> = {};
        const recording: Fetch = async (_url, init) => {
            sent = JSON.parse(String(init?.body)) as Record<string, unknown>;

            return Response.json({ refused: "checkUrl" });
        };

        await expect(callHttpEngine(recording, "http://engine", { ...input, ...extra })).rejects.toMatchObject({ code: "engine_refused" });

        return sent;
    };

    it("leaves the area out for Germany and for a site with none, so the request is the one an older engine takes", async () => {
        expect(await bodyOf({})).not.toHaveProperty("area");
        expect(await bodyOf({ legalArea: "de" })).not.toHaveProperty("area");
    });

    it("sends the area of an Austrian or Swiss site", async () => {
        expect((await bodyOf({ legalArea: "at" }))["area"]).toBe("at");
        expect((await bodyOf({ legalArea: "ch" }))["area"]).toBe("ch");
    });

    it("sends the countries whose rules are on only when there are some, so an older engine takes the request as before", async () => {
        expect(await bodyOf({ legalArea: "at" })).not.toHaveProperty("areaRules");
        expect(await bodyOf({ areaRules: [], legalArea: "at" } as never)).not.toHaveProperty("areaRules");
        expect((await bodyOf({ areaRules: ["at"], legalArea: "at" } as never))["areaRules"]).toEqual(["at"]);
    });
});

/** A network with one site that proves ownership and one engine that records what it was asked and answers a report. */
const engine = { asked: [] as Record<string, unknown>[], answer: () => report() as unknown };
const tokens = new Map<string, string>();
const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        engine.asked.push(JSON.parse(String(init?.body)) as Record<string, unknown>);

        return Response.json({ ms: 5, report: engine.answer() });
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token
        ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } })
        : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = (flag?: "1", countries: { LEGAL_AREA_AT?: string; LEGAL_AREA_CH?: string } = {}) =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", ENGINE_URL: "http://engine.test", ...(flag === undefined ? {} : { LEGAL_AREA_ENABLED: flag }), ...countries },
        fetch: network,
        functions: {
            "privacy:eraseOrganization": privacy.eraseOrganization,
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "runs:execute": runs.execute,
            "runs:fail": runs.fail,
            "runs:finish": runs.finish,
            "runs:runTarget": runs.runTarget,
            "runs:scheduled": runs.scheduled,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
            "verification:recheck": verification.recheck,
        } as never,
        queues: ["alertQueue"],
        shardKey: ORG,
    }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    engine.asked = [];
    engine.answer = () => report();
    tokens.clear();
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
        await t.scheduler.advance(1000);
    }
};

const site = async (t: Harness, host = "kunde.example.at") => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = await t.mutation(sites.create, { address: host, cadence: "weekly", language: "de", minAlertSeverity: "high", recipients: ["a@example.de"] });

    tokens.set(host, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await settle(t);
    engine.asked = [];

    return siteId;
};

const check = async (t: Harness, siteId: Awaited<ReturnType<typeof site>>) => {
    vi.setSystemTime(Date.now() + 60_000);
    await t.mutation(runs.start, { siteId });
    await settle(t);
};

describe("setting the area", () => {
    it("is refused while the switch is off, whatever a client sends, and the site stays German", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await expect(t.mutation(sites.update, { legalArea: "at", siteId })).rejects.toMatchObject({ code: "UNPROCESSABLE" });

        const got = await t.query(sites.get, { siteId });

        expect(got.legalAreaEnabled).toBe(false);
        expect(got.site.legalArea).toBeUndefined();
    });

    it("lets a save that does not change the area through while the switch is off", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.mutation(sites.update, { legalArea: "de", name: "Kunde", siteId });

        expect((await t.query(sites.get, { siteId })).site.name).toBe("Kunde");
    });

    it("is on with the switch: owners and admins may set it, members and viewers may not", async () => {
        const t = (current = harness("1"));
        const siteId = await site(t);

        expect((await t.query(sites.get, { siteId })).legalAreaEnabled).toBe(true);

        await t.withIdentity(admin).mutation(sites.update, { legalArea: "at", siteId });
        expect((await t.query(sites.get, { siteId })).site.legalArea).toBe("at");

        await t.withIdentity(owner).mutation(sites.update, { legalArea: "ch", siteId });
        expect((await t.query(sites.get, { siteId })).site.legalArea).toBe("ch");

        for (const identity of [member, viewer]) {
            await expect(t.withIdentity(identity).mutation(sites.update, { legalArea: "de", siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        }

        expect((await t.query(sites.get, { siteId })).site.legalArea).toBe("ch");
    });

    it("does not set it from the domain ending: a .at site stays German until the owner says otherwise", async () => {
        const t = (current = harness("1"));
        const siteId = await site(t, "kunde.example.at");

        expect((await t.query(sites.get, { siteId })).site.legalArea).toBeUndefined();

        await check(t, siteId);
        expect(engine.asked.at(-1)).not.toHaveProperty("area");
    });

    it("records each change with the area before and after, and only a change", async () => {
        const t = (current = harness("1"));
        const siteId = await site(t);

        await t.mutation(sites.update, { legalArea: "at", name: "Kunde", siteId });
        // The form sends every field on every save: the same area again is no entry.
        await t.mutation(sites.update, { legalArea: "at", name: "Kunde 2", siteId });
        await t.mutation(sites.update, { legalArea: "ch", siteId });

        const feed = (await t.query(activity.forSite, { siteId })).filter((entry) => entry.action === "site.legal_area_changed");

        expect(feed.map((entry) => `${String(entry.meta["from"])} → ${String(entry.meta["to"])}`).toSorted()).toEqual(["at → ch", "de → at"]);
        expect(feed.every((entry) => entry.actorId === "u1")).toBe(true);

        // The area is not also written into the general "settings changed" entry.
        const updated = (await t.query(activity.forSite, { siteId })).filter((entry) => entry.action === "site.updated").map((entry) => entry.meta["fields"]);

        expect(updated).toEqual([["name"], ["name"]]);
        expect(FEED["site.legal_area_changed"]?.meta).toEqual(["from", "to"]);
    });
});

describe("a check of a site with an area", () => {
    it("asks the engine for the area only when the switch is on and the area is not Germany", async () => {
        const t = (current = harness("1"));
        const siteId = await site(t);

        await check(t, siteId);
        expect(engine.asked.at(-1)).not.toHaveProperty("area");

        await t.mutation(sites.update, { legalArea: "at", siteId });
        await check(t, siteId);
        expect(engine.asked.at(-1)?.["area"]).toBe("at");

        await t.mutation(sites.update, { legalArea: "de", siteId });
        await check(t, siteId);
        expect(engine.asked.at(-1)).not.toHaveProperty("area");
    });

    it("checks every site as a German one while the switch is off, even one whose area was stored", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.run((ctx) => ctx.db.patch("sites", siteId, { legalArea: "ch" }));
        await check(t, siteId);

        expect(engine.asked.length).toBeGreaterThan(0);
        expect(engine.asked.at(-1)).not.toHaveProperty("area");
    });

    it("hands a site that is not German to the run's target, and a German one nothing", async () => {
        const t = (current = harness("1"));
        const siteId = await site(t);
        const targetOf = async () => {
            vi.setSystemTime(Date.now() + 60_000);
            await t.mutation(runs.start, { siteId });

            const runId = (await t.query(runs.list, { siteId }))[0]?._id as never;
            const target = await t.run((ctx) => ctx.runQuery(runs.runTarget, { organizationId: ORG, runId }));

            await settle(t);

            return target;
        };

        expect(await targetOf()).not.toHaveProperty("legalArea");
        await t.mutation(sites.update, { legalArea: "at", siteId });
        expect((await targetOf())?.legalArea).toBe("at");
    });
});

describe("a check of a site whose country has rules of its own", () => {
    const rulesOf = () => engine.asked.at(-1)?.["areaRules"];

    it("passes the country only while the switch, the area and the country's flag are all on", async () => {
        const t = (current = harness("1", { LEGAL_AREA_AT: "1" }));
        const siteId = await site(t);

        await check(t, siteId);
        expect(rulesOf()).toBeUndefined();

        await t.mutation(sites.update, { legalArea: "at", siteId });
        await check(t, siteId);
        expect(rulesOf()).toEqual(["at"]);

        // The flag of the other country does not make this site's request differ.
        await t.mutation(sites.update, { legalArea: "ch", siteId });
        await check(t, siteId);
        expect(engine.asked.at(-1)?.["area"]).toBe("ch");
        expect(rulesOf()).toBeUndefined();
    });

    it("passes none while the country's flag is off, even though the area is passed", async () => {
        const t = (current = harness("1"));
        const siteId = await site(t);

        await t.mutation(sites.update, { legalArea: "at", siteId });
        await check(t, siteId);

        expect(engine.asked.at(-1)?.["area"]).toBe("at");
        expect(rulesOf()).toBeUndefined();
    });

    it("passes none while the switch of the setting is off, whatever the country flags and the stored area are", async () => {
        const t = (current = harness(undefined, { LEGAL_AREA_AT: "1", LEGAL_AREA_CH: "1" }));
        const siteId = await site(t);

        await t.run((ctx) => ctx.db.patch("sites", siteId, { legalArea: "at" }));
        await check(t, siteId);

        expect(engine.asked.at(-1)).not.toHaveProperty("area");
        expect(rulesOf()).toBeUndefined();
    });

    it("passes none for a German site", async () => {
        const t = (current = harness("1", { LEGAL_AREA_AT: "1", LEGAL_AREA_CH: "1" }));
        const siteId = await site(t);

        await check(t, siteId);

        expect(rulesOf()).toBeUndefined();
    });

    it("tells the settings page which countries have rules of their own", async () => {
        const t = (current = harness("1", { LEGAL_AREA_CH: "1" }));
        const siteId = await site(t);

        expect((await t.query(sites.get, { siteId })).legalAreaRules).toEqual({ at: false, ch: true });
    });

    it("keeps the area and the countries the engine wrote into the report, up to the page that reads it", async () => {
        const t = (current = harness("1", { LEGAL_AREA_AT: "1" }));
        const siteId = await site(t);

        await t.mutation(sites.update, { legalArea: "at", siteId });
        engine.answer = () => ({ ...report(), areaRules: ["at"], legalArea: "at" });
        await check(t, siteId);

        const runId = (await t.query(runs.list, { siteId }))[0]?._id as never;
        const stored = await t.query(runs.get, { runId });
        const view = readReport(stored.report ?? "");

        expect(view).toMatchObject({ areaRules: ["at"], legalArea: "at" });
    });

    it("reads a report the engine made without them as a German one", async () => {
        const t = (current = harness("1", { LEGAL_AREA_AT: "1" }));
        const siteId = await site(t);

        await check(t, siteId);

        const runId = (await t.query(runs.list, { siteId }))[0]?._id as never;
        const view = readReport((await t.query(runs.get, { runId })).report ?? "");

        expect(view?.legalArea).toBeUndefined();
        expect(view?.areaRules).toEqual([]);
    });
});

describe("the owner's statement about the EU", () => {
    const asked = () => engine.asked.at(-1);

    it("is refused while the switch is off, and for a site that is not Swiss, whatever a client sends", async () => {
        const off = (current = harness());
        const offSite = await site(off);

        await expect(off.mutation(sites.update, { euTarget: true, siteId: offSite })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
        off.close();

        const t = (current = harness("1"));
        const siteId = await site(t);

        await expect(t.mutation(sites.update, { euTarget: true, siteId })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
        await t.mutation(sites.update, { legalArea: "at", siteId });
        await expect(t.mutation(sites.update, { euTarget: true, siteId })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
        expect((await t.query(sites.get, { siteId })).site.euTarget).toBeUndefined();
    });

    it("lets a save that does not change it through, and a person who may not manage the site not set it", async () => {
        const t = (current = harness("1"));
        const siteId = await site(t);

        await t.mutation(sites.update, { euTarget: false, name: "Kunde", siteId });
        expect((await t.query(sites.get, { siteId })).site.name).toBe("Kunde");

        await t.mutation(sites.update, { legalArea: "ch", siteId });
        await t.withIdentity(admin).mutation(sites.update, { euTarget: true, siteId });
        expect((await t.query(sites.get, { siteId })).site.euTarget).toBe(true);

        for (const identity of [member, viewer]) {
            await expect(t.withIdentity(identity).mutation(sites.update, { euTarget: false, siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        }
    });

    it("is recorded with the answer before and after, only when it changed, and not also in the entry of the settings", async () => {
        const t = (current = harness("1"));
        const siteId = await site(t);

        await t.mutation(sites.update, { legalArea: "ch", siteId });
        await t.mutation(sites.update, { euTarget: true, siteId });
        await t.mutation(sites.update, { euTarget: true, siteId });
        await t.mutation(sites.update, { euTarget: false, siteId });

        const entries = await t.query(activity.forSite, { siteId });
        const changes = entries.filter((entry) => entry.action === "site.eu_target_changed").map((entry) => `${String(entry.meta["from"])} → ${String(entry.meta["to"])}`);

        expect(changes.toSorted()).toEqual(["false → true", "true → false"]);
        expect(entries.filter((entry) => entry.action === "site.updated").flatMap((entry) => entry.meta["fields"] as string[])).not.toContain("euTarget");
        expect(FEED["site.eu_target_changed"]?.meta).toEqual(["from", "to"]);
    });

    it("reaches the engine only for a Swiss site whose Swiss rules are on", async () => {
        const t = (current = harness("1", { LEGAL_AREA_CH: "1" }));
        const siteId = await site(t);

        await t.mutation(sites.update, { legalArea: "ch", siteId });
        await check(t, siteId);
        expect(asked()).not.toHaveProperty("euTarget");

        await t.mutation(sites.update, { euTarget: true, siteId });
        await check(t, siteId);
        expect(asked()?.["euTarget"]).toBe(true);
        expect(asked()?.["areaRules"]).toEqual(["ch"]);

        // The statement stays stored, but a site that is no longer Swiss does not send it.
        await t.mutation(sites.update, { legalArea: "at", siteId });
        await check(t, siteId);
        expect(asked()).not.toHaveProperty("euTarget");
    });

    it("is not sent while the Swiss flag is off or the switch is off, whatever is stored", async () => {
        const noFlag = (current = harness("1"));
        const first = await site(noFlag);

        await noFlag.mutation(sites.update, { legalArea: "ch", siteId: first });
        await noFlag.mutation(sites.update, { euTarget: true, siteId: first });
        await check(noFlag, first);
        expect(asked()).not.toHaveProperty("euTarget");
        noFlag.close();

        const noSwitch = (current = harness(undefined, { LEGAL_AREA_CH: "1" }));
        const second = await site(noSwitch);

        await noSwitch.run((ctx) => ctx.db.patch("sites", second, { euTarget: true, legalArea: "ch" }));
        await check(noSwitch, second);
        expect(asked()).not.toHaveProperty("euTarget");
    });

    it("is part of the engine request only with the area ch and only when true", async () => {
        const input = { budget: 60, locale: "de" as const, origin: "https://example.ch", pinned: [], rotation: [] };
        const bodyOf = async (extra: Record<string, unknown>): Promise<Record<string, unknown>> => {
            let sent: Record<string, unknown> = {};
            const recording: Fetch = async (_url, init) => {
                sent = JSON.parse(String(init?.body)) as Record<string, unknown>;

                return Response.json({ refused: "checkUrl" });
            };

            await expect(callHttpEngine(recording, "http://engine", { ...input, ...extra } as never)).rejects.toMatchObject({ code: "engine_refused" });

            return sent;
        };

        expect((await bodyOf({ areaRules: ["ch"], euTarget: true, legalArea: "ch" }))["euTarget"]).toBe(true);
        expect(await bodyOf({ areaRules: ["ch"], euTarget: false, legalArea: "ch" })).not.toHaveProperty("euTarget");
        expect(await bodyOf({ areaRules: ["at"], euTarget: true, legalArea: "at" })).not.toHaveProperty("euTarget");
        expect(await bodyOf({ euTarget: true })).not.toHaveProperty("euTarget");
    });

    it("is kept from the report the engine made, up to the page that reads it, and only for a Swiss report", async () => {
        const t = (current = harness("1", { LEGAL_AREA_CH: "1" }));
        const siteId = await site(t);

        await t.mutation(sites.update, { legalArea: "ch", siteId });
        engine.answer = () => ({ ...report(), areaRules: ["ch"], euTarget: true, legalArea: "ch" });
        await check(t, siteId);

        const runId = (await t.query(runs.list, { siteId }))[0]?._id as never;
        const view = readReport((await t.query(runs.get, { runId })).report ?? "");

        expect(view?.euTarget).toBe(true);
        expect(readReport(JSON.stringify({ ...report(), euTarget: true }))?.euTarget).toBeUndefined();
    });
});
