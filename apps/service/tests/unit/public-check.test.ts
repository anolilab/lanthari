import { describe, expect, it, vi } from "vitest";

import { EngineError } from "../../lunora/lib/engine";
import { readFileSync } from "node:fs";

import { LIMITS as PAGE_LIMITS } from "../../lunora/lib/public-check-limits";
import { publicCheck, publicCheckLocale, visitorKey } from "../../lunora/lib/public-check";
import type { PublicCheckDeps } from "../../lunora/lib/public-check";
import { hashVisitor, VISITOR_PURPOSE } from "../../lunora/lib/visitor-hash";
import { hostnameOf, verifyTurnstile } from "../../lunora/lib/turnstile";
import { FREE_CHECK_ACTION } from "../../lunora/lib/turnstile-action";
import { report } from "../support/report";

const output = { ms: 1, report: report() };
const deps = (overrides: Partial<PublicCheckDeps> = {}): PublicCheckDeps => ({
    allow: vi.fn(async () => true),
    check: vi.fn(async () => output),
    // The key as the grouped address, so the cases below read the counters by it; the hash itself is in the cases of `visitor key hash`.
    hashVisitor: async (visitor: string) => visitor,
    killed: false,
    monthKey: "2026-11",
    verifyBot: vi.fn(async () => true),
    ...overrides,
});
const input = { address: "beispiel.de", from: "home" as const, ip: "1.2.3.4", locale: "de" as const, token: "t" };

describe("public check", () => {
    it("answers with the report and checks the normalised origin", async () => {
        const d = deps();

        expect(await publicCheck(input, d)).toMatchObject({ ok: true, origin: "https://beispiel.de" });
        expect(d.check).toHaveBeenCalledWith("https://beispiel.de", "de");
    });

    it("stores the report of a finished check and answers with its link, and still answers when the store gives none", async () => {
        const save = vi.fn(async () => ({ checkedAt: 42, expiresAt: 99, token: "tok" }));

        expect(await publicCheck(input, deps({ save }))).toMatchObject({ checkedAt: 42, ok: true, reused: false, token: "tok" });
        expect(save).toHaveBeenCalledWith("https://beispiel.de", "de", output.report);

        const without = await publicCheck(input, deps({ save: vi.fn(async () => undefined) }));

        expect(without).toMatchObject({ ok: true, reused: false });
        expect(without.ok && without.token).toBeUndefined();
    });

    it("answers a page checked within the window from its stored result: no engine, no run counter, no wake-up, one reuse count", async () => {
        const count = vi.fn(async () => undefined);
        const reuse = vi.fn(async () => ({ checkedAt: 99, expiresAt: 500, report: { stored: true }, token: "old" }));
        const d = deps({ count, reuse, warm: vi.fn() });

        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));

        try {
            expect(await publicCheck(input, d)).toEqual({ checkedAt: 99, expiresAt: 500, ok: true, origin: "https://beispiel.de", report: { stored: true }, reused: true, token: "old" });
            expect(d.check).not.toHaveBeenCalled();
            // Only the visitor's own counter for reads: not the hour, day or month counters of a run.
            expect(d.allow).toHaveBeenCalledTimes(1);
            expect(d.allow).toHaveBeenCalledWith(expect.stringMatching(/^pub:r:/), 30, 3_600_000);
            expect(d.warm).not.toHaveBeenCalled();
            expect(count).toHaveBeenCalledWith("free_check_reused");
            expect(count).not.toHaveBeenCalledWith("free_check_started");

            // Six hours back, for the same address and language: four runs of a page a day.
            const [origin, locale, since] = reuse.mock.calls[0] as unknown as [string, string, number];

            expect([origin, locale]).toEqual(["https://beispiel.de", "de"]);
            expect(Date.now() - since).toBe(6 * 3_600_000);
        } finally {
            vi.useRealTimers();
        }
    });

    it("refuses a visitor who reads stored results too often, without an engine run", async () => {
        const reuse = vi.fn(async () => ({ checkedAt: 1, expiresAt: 2, report: {}, token: "t" }));
        const d = deps({ allow: vi.fn(async () => false), reuse });

        expect(await publicCheck(input, d)).toEqual({ code: "rate_limited", ok: false, status: 429 });
        // The counter comes first: a visitor over it never makes the store read a row.
        expect(reuse).not.toHaveBeenCalled();
        expect(d.check).not.toHaveBeenCalled();
    });

    it("answers with the stored report when another check of the page stored its result first, so the link opens what the visitor sees", async () => {
        const save = vi.fn(async () => ({ checkedAt: 7, expiresAt: 70, keptReport: { from: "the first check" }, token: "first" }));

        expect(await publicCheck(input, deps({ save }))).toEqual({ checkedAt: 7, expiresAt: 70, ok: true, origin: "https://beispiel.de", report: { from: "the first check" }, reused: true, token: "first" });
    });

    it("asks for a stored result only after the bot check, and runs the engine when there is none", async () => {
        const reuse = vi.fn(async () => undefined);
        const bot = deps({ reuse, verifyBot: vi.fn(async () => false) });

        expect(await publicCheck(input, bot)).toEqual({ code: "bot_check_failed", ok: false, status: 403 });
        expect(reuse).not.toHaveBeenCalled();

        const d = deps({ reuse });

        expect(await publicCheck(input, d)).toMatchObject({ ok: true, reused: false });
        expect(d.check).toHaveBeenCalledTimes(1);
    });

    it("refuses with a fixed code and does no work when killed, badly addressed, not human, or over a limit", async () => {
        const killed = deps({ killed: true });
        const bot = deps({ verifyBot: vi.fn(async () => false) });
        const rate = deps({ allow: vi.fn(async (key: string) => !key.startsWith("pub:h:")) });
        const budget = deps({ allow: vi.fn(async (key: string) => !key.startsWith("pub:global:")) });

        expect(await publicCheck(input, killed)).toEqual({ code: "killed", ok: false, status: 503 });
        expect(await publicCheck({ ...input, address: "localhost" }, deps())).toEqual({ code: "bad_address", ok: false, status: 400 });
        expect(await publicCheck(input, bot)).toEqual({ code: "bot_check_failed", ok: false, status: 403 });
        expect(await publicCheck(input, rate)).toEqual({ code: "rate_limited", ok: false, status: 429 });
        expect(await publicCheck(input, budget)).toEqual({ code: "budget_exhausted", ok: false, status: 503 });

        for (const d of [killed, bot, rate, budget]) {
            expect(d.check).not.toHaveBeenCalled();
        }
    });

    it("wakes the engine once the bot check has passed, and never for a visitor who failed it or asked for no site", async () => {
        const warm = vi.fn();

        await publicCheck(input, deps({ warm }));
        expect(warm).toHaveBeenCalledTimes(1);

        const failed = vi.fn();
        const unaddressed = vi.fn();
        const killed = vi.fn();

        await publicCheck(input, deps({ verifyBot: vi.fn(async () => false), warm: failed }));
        await publicCheck({ ...input, address: "localhost" }, deps({ warm: unaddressed }));
        await publicCheck(input, deps({ killed: true, warm: killed }));

        expect(failed).not.toHaveBeenCalled();
        expect(unaddressed).not.toHaveBeenCalled();
        expect(killed).not.toHaveBeenCalled();
    });

    it("wakes the engine before the counters, so the start overlaps them", async () => {
        const order: string[] = [];

        await publicCheck(input, deps({ allow: vi.fn(async () => (order.push("allow"), true)), warm: () => order.push("warm") }));

        expect(order[0]).toBe("warm");
    });

    it("checks the bot token before it spends any counter", async () => {
        const d = deps({ verifyBot: vi.fn(async () => false) });

        await publicCheck(input, d);

        expect(d.allow).not.toHaveBeenCalled();
    });

    it("counts per visitor and globally, with the documented limits", async () => {
        const d = deps();

        await publicCheck(input, d);

        // The topic pages state these numbers from `public-check-limits`; the server must enforce the very same ones.
        expect(d.allow).toHaveBeenCalledWith("pub:h:1.2.3.4", PAGE_LIMITS.hourPerVisitor, 3_600_000);
        expect(d.allow).toHaveBeenCalledWith("pub:d:1.2.3.4", PAGE_LIMITS.dayPerVisitor, 86_400_000);
        expect(d.allow).toHaveBeenCalledWith("pub:global:2026-11", PAGE_LIMITS.globalPerMonth, 31 * 86_400_000);
    });

    it("turns an engine failure into a fixed code, never the engine's message", async () => {
        const failing = deps({ check: vi.fn(async () => { throw new EngineError("engine_unavailable"); }) });
        const refusing = deps({ check: vi.fn(async () => { throw new EngineError("engine_refused"); }) });

        expect(await publicCheck(input, failing)).toEqual({ code: "engine_error", ok: false, status: 502 });
        expect(await publicCheck(input, refusing)).toEqual({ code: "bad_address", ok: false, status: 400 });
    });

    it("logs a failure line only for service-side engine failures, not for a refused address or an unreachable site", async () => {
        const logged: string[] = [];
        const log = (event: string) => {
            logged.push(event);
        };
        const ours = deps({ check: vi.fn(async () => { throw new EngineError("engine_unavailable"); }), log });
        const refused = deps({ check: vi.fn(async () => { throw new EngineError("engine_refused"); }), log });
        const unreachable = deps({ check: vi.fn(async () => { throw new EngineError("site_unreachable"); }), log });

        await publicCheck(input, ours);
        await publicCheck(input, refused);
        await publicCheck(input, unreachable);

        expect(logged).toEqual(["free_check_engine_failed"]);
    });

    it("says so when the site itself did not answer", async () => {
        const unreachable = deps({ check: vi.fn(async () => { throw new EngineError("site_unreachable"); }) });

        expect(await publicCheck(input, unreachable)).toEqual({ code: "site_unreachable", ok: false, status: 422 });
    });
});

describe("the language of the free check's report", () => {
    it("reads 'en' as English and anything else as German", () => {
        expect(publicCheckLocale("en")).toBe("en");
        expect(publicCheckLocale("de")).toBe("de");

        for (const value of [undefined, null, "", "fr", "EN", "en ", 1, true, {}, ["en"]]) {
            expect(publicCheckLocale(value)).toBe("de");
        }
    });

    it("hands the language to the engine and leaves the counters and limits as they were", async () => {
        const german = deps();
        const english = deps();

        await publicCheck({ ...input, locale: "en" }, english);
        await publicCheck(input, german);

        expect(english.check).toHaveBeenCalledWith("https://beispiel.de", "en");
        expect(german.check).toHaveBeenCalledWith("https://beispiel.de", "de");
        expect(vi.mocked(english.allow).mock.calls).toStrictEqual(vi.mocked(german.allow).mock.calls);
    });

    it.each(["robots_blocked", "robots_unreadable"] as const)("answers a site whose robots.txt keeps the checker out (%s) with its own code and a 422, which is no failure of the check", async (code) => {
        const d = deps({ check: vi.fn(async () => Promise.reject(new EngineError(code))) });

        expect(await publicCheck(input, d)).toEqual({ code, ok: false, status: 422 });
    });

    it("has a visitor message for each of the two codes, in German and English, that names the checker, says that no page content was stored or returned and tells the operator what helps", () => {
        const page = readFileSync(new URL("../../src/components/pages/check-page.tsx", import.meta.url), "utf8");
        const english = readFileSync(new URL("../../src/locales/en/messages.po", import.meta.url), "utf8");
        const pair = (start: string): [string, string] | undefined => {
            const entry = new RegExp(`msgid "(${start}[^"]+)"\\nmsgstr "([^"]+)"`, "u").exec(english);

            return entry === null ? undefined : [entry[1] ?? "", entry[2] ?? ""];
        };
        const closed = pair("Die robots\\.txt dieser Website sperrt sie");
        const unreadable = pair("Die robots\\.txt dieser Website antwortet mit einem Serverfehler");

        expect(page).toContain("robots_blocked: msg`Die robots.txt dieser Website sperrt sie für die Prüfung (${CHECKER_NAME}). Von der Website wurde kein Seiteninhalt gespeichert oder ausgegeben. Wenn du die Website betreibst, erlaubst du die Prüfung mit einem Abschnitt für ${CHECKER_NAME} in der robots.txt, oder du bestätigst deine Domain und prüfst mit einem Konto.`");
        expect(page).toContain("robots_unreadable: msg`Die robots.txt dieser Website antwortet mit einem Serverfehler oder gar nicht, deshalb liest die Prüfung (${CHECKER_NAME}) die Website nicht. Von der Website wurde kein Seiteninhalt gespeichert oder ausgegeben. Wenn du die Website betreibst, musst du die robots.txt reparieren; ein Abschnitt für ${CHECKER_NAME} hilft dabei nicht.`");
        expect(closed?.[1]).toBe("This website's robots.txt closes it to the check ({CHECKER_NAME}). No page content of the website was stored or returned. If you run the website, you allow the check with a section for {CHECKER_NAME} in your robots.txt, or you confirm your domain and check with an account.");
        expect(unreadable?.[1]).toBe("This website's robots.txt answers with a server error or not at all, so the check ({CHECKER_NAME}) does not read the website. No page content of the website was stored or returned. If you run the website, you have to fix the robots.txt; a section for {CHECKER_NAME} does not help.");
        expect(page).not.toContain("Gehört dir die Website");
    });

    it("refuses a website on the block list with its own code and a 422 before any reuse, counter or engine run, and counts it on its own, not as a failure", async () => {
        const count = vi.fn(async () => undefined);
        const blocked = vi.fn(async () => true);
        const reuse = vi.fn(async () => ({ checkedAt: 1, expiresAt: 2, report: {}, token: "old" }));
        const d = deps({ blocked, count, reuse, warm: vi.fn() });

        expect(await publicCheck({ ...input, address: "https://WWW.Beispiel.de/impressum" }, d)).toEqual({ code: "site_blocked", ok: false, status: 422 });
        expect(blocked).toHaveBeenCalledWith("beispiel.de");
        expect(reuse).not.toHaveBeenCalled();
        expect(d.allow).not.toHaveBeenCalled();
        expect(d.check).not.toHaveBeenCalled();
        expect(d.warm).not.toHaveBeenCalled();
        expect(count).toHaveBeenCalledTimes(1);
        expect(count).toHaveBeenCalledWith("free_check_blocked");
    });

    it("asks the block list after the bot check, and lets a website that is not on it through to the run", async () => {
        const d = deps({ blocked: vi.fn(async () => false), verifyBot: vi.fn(async () => false) });

        expect(await publicCheck(input, d)).toEqual({ code: "bot_check_failed", ok: false, status: 403 });
        expect(d.blocked).not.toHaveBeenCalled();

        const open = deps({ blocked: vi.fn(async () => false) });

        expect(await publicCheck(input, open)).toMatchObject({ ok: true });
        expect(open.check).toHaveBeenCalledTimes(1);
    });

    it("does not let a check through when the block list cannot be read", async () => {
        const d = deps({ blocked: vi.fn(async () => Promise.reject(new Error("the store did not answer"))) });

        expect(await publicCheck(input, d)).toEqual({ code: "engine_error", ok: false, status: 502 });
        expect(d.check).not.toHaveBeenCalled();
        expect(d.allow).not.toHaveBeenCalled();
    });

    it("has a visitor message for a website that asked not to be checked, in German and English", () => {
        const page = readFileSync(new URL("../../src/components/pages/check-page.tsx", import.meta.url), "utf8");
        const english = readFileSync(new URL("../../src/locales/en/messages.po", import.meta.url), "utf8");

        expect(page).toContain("site_blocked: msg`Für diese Website findet auf Wunsch der betroffenen Seite keine kostenlose Prüfung statt.`");
        expect(english).toContain('msgid "Für diese Website findet auf Wunsch der betroffenen Seite keine kostenlose Prüfung statt."\nmsgstr "At the request of the party concerned, there is no free check for this website."');
    });

    it("answers an engine that did not follow the file as an engine error, never with a report", async () => {
        const d = deps({ check: vi.fn(async () => Promise.reject(new EngineError("engine_unavailable"))) });

        expect(await publicCheck(input, d)).toEqual({ code: "engine_error", ok: false, status: 502 });
    });

    it("is sent by the page from its own language, read by the route through the helper, and passed to the engine call", () => {
        const page = readFileSync(new URL("../../src/components/pages/check-page.tsx", import.meta.url), "utf8");
        const route = readFileSync(new URL("../../lunora/http.ts", import.meta.url), "utf8");

        expect(page).toContain("JSON.stringify({ address, from, locale, token })");
        expect(page).toMatch(/runCheck\(address, toBlogLocale\(i18n\.locale\), token, checkOrigin\)/u);
        expect(route).toContain("locale: publicCheckLocale(body.locale)");
        expect(route).toMatch(/check: \(origin, locale\) => callHttpEngine\(engineFetch, engineUrl, \{ budget: planById\("free"\)\.limits\.pagesPerCheck, locale, origin/u);
        expect(route).not.toMatch(/locale: "de", origin: origin/u);
    });
});

describe("Turnstile", () => {
    const answer = (body: unknown, ok = true) => vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 })) as unknown as typeof fetch;

    const ours = { hostname: "lanthari.test", secret: "secret" };
    const valid = { action: FREE_CHECK_ACTION, hostname: "lanthari.test", success: true };

    it("accepts only an explicit success", async () => {
        expect(await verifyTurnstile(answer(valid), ours, "token", "1.2.3.4")).toBe(true);
        expect(await verifyTurnstile(answer({ ...valid, success: false }), ours, "token", undefined)).toBe(false);
        expect(await verifyTurnstile(answer({}), ours, "token", undefined)).toBe(false);
        expect(await verifyTurnstile(answer(valid, false), ours, "token", undefined)).toBe(false);
    });

    it("refuses a token made on another page or by another widget", async () => {
        const { action: _action, ...withoutAction } = valid;
        const { hostname: _hostname, ...withoutHostname } = valid;

        for (const other of [{ ...valid, hostname: "lanthari.test.example" }, { ...valid, hostname: "" }, { ...valid, action: "sign-in" }, { ...valid, action: "" }, withoutAction, withoutHostname]) {
            expect(await verifyTurnstile(answer(other), ours, "token", undefined)).toBe(false);
        }
    });

    it("refuses every live token while the Worker does not know its own address", async () => {
        expect(hostnameOf(undefined)).toBeUndefined();
        expect(hostnameOf("not an address")).toBeUndefined();
        expect(hostnameOf("https://lanthari.test:8443/path")).toBe("lanthari.test");
        expect(await verifyTurnstile(answer(valid), { ...ours, hostname: undefined }, "token", undefined)).toBe(false);
        expect(await verifyTurnstile(answer({ action: FREE_CHECK_ACTION, success: true }), { ...ours, hostname: undefined }, "token", undefined)).toBe(false);
    });

    it("accepts Cloudflare's own test secret, whose answer names no action, and only a success of it", async () => {
        const testing = { hostname: "example.com", metadata: { result_with_testing_key: true }, success: true };

        expect(await verifyTurnstile(answer(testing), ours, "token", undefined)).toBe(true);
        expect(await verifyTurnstile(answer({ ...testing, success: false }), ours, "token", undefined)).toBe(false);
        expect(await verifyTurnstile(answer({ ...testing, metadata: { result_with_testing_key: "true" } }), ours, "token", undefined)).toBe(false);
    });

    it("gives the page's widget the action the server asks for", () => {
        const page = readFileSync(new URL("../../src/components/pages/check-page.tsx", import.meta.url), "utf8");

        expect(page).toContain("turnstile.render(element, { action: FREE_CHECK_ACTION,");
        // What Cloudflare allows as an action: letters, digits, `_` and `-`, up to 32 characters.
        expect(FREE_CHECK_ACTION).toMatch(/^[\w-]{1,32}$/u);
    });

    it("fails closed without a secret, without a token, and when Cloudflare is unreachable", async () => {
        const fetchFn = answer(valid);

        expect(await verifyTurnstile(fetchFn, { ...ours, secret: undefined }, "token", undefined)).toBe(false);
        expect(await verifyTurnstile(fetchFn, ours, undefined, undefined)).toBe(false);
        expect(fetchFn).not.toHaveBeenCalled();
        expect(await verifyTurnstile((async () => { throw new TypeError("network"); }) as typeof fetch, ours, "token", undefined)).toBe(false);
    });
});

describe("visitorKey", () => {
    it("keeps an IPv4 address and counts an IPv6 address by its /64", () => {
        expect(visitorKey("203.0.113.7")).toBe("203.0.113.7");
        expect(visitorKey("2001:db8:abcd:12::1")).toBe(visitorKey("2001:db8:abcd:12:ffff:ffff:ffff:ffff"));
        expect(visitorKey("2001:db8:abcd:12::1")).not.toBe(visitorKey("2001:db8:abcd:13::1"));
        expect(visitorKey("2001:DB8:ABCD:12::1")).toBe("v6:2001:0db8:abcd:0012");
        expect(visitorKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
        expect(visitorKey("[2001:db8::1]")).toBe("v6:2001:0db8:0000:0000");
    });

    it("counts a missing address as one shared visitor, not as unlimited", () => {
        expect(visitorKey(undefined)).toBe("unknown");
        expect(visitorKey("")).toBe("unknown");
    });
});

describe("the visitor in the counter keys is a keyed hash", () => {
    const SECRET = "test-secret-of-the-worker";

    it("is 22 characters of base64url, the same for the same visitor and secret, another for another visitor or secret, and never holds the address", async () => {
        const a = await hashVisitor(SECRET, visitorKey("203.0.113.7"));

        expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
        expect(await hashVisitor(SECRET, visitorKey("203.0.113.7"))).toBe(a);
        expect(await hashVisitor(SECRET, visitorKey("203.0.113.8"))).not.toBe(a);
        expect(await hashVisitor("another-secret", visitorKey("203.0.113.7"))).not.toBe(a);
        // The /64 grouping is kept: two addresses of one IPv6 network are one visitor, and two networks are two.
        expect(await hashVisitor(SECRET, visitorKey("2001:db8:abcd:12::1"))).toBe(await hashVisitor(SECRET, visitorKey("2001:db8:abcd:12:ffff::2")));
        expect(await hashVisitor(SECRET, visitorKey("2001:db8:abcd:12::1"))).not.toBe(await hashVisitor(SECRET, visitorKey("2001:db8:abcd:13::1")));
        expect(VISITOR_PURPOSE).toBe("visitor:v1");
    });

    it("keys the three counters of a check by the hash, with the same limits and windows as before, and nothing of the address", async () => {
        const d = deps({ hashVisitor: (visitor) => hashVisitor(SECRET, visitor), reuse: vi.fn(async () => undefined) });
        const hashed = await hashVisitor(SECRET, "203.0.113.7");

        expect(await publicCheck({ ...input, ip: "203.0.113.7" }, d)).toMatchObject({ ok: true });
        expect(vi.mocked(d.allow).mock.calls.map(([key, limit, window]) => [key, limit, window])).toEqual([
            [`pub:r:${hashed}`, 30, 3_600_000],
            [`pub:h:${hashed}`, PAGE_LIMITS.hourPerVisitor, 3_600_000],
            [`pub:d:${hashed}`, PAGE_LIMITS.dayPerVisitor, 86_400_000],
            ["pub:global:2026-11", PAGE_LIMITS.globalPerMonth, 31 * 86_400_000],
        ]);
        expect(JSON.stringify(vi.mocked(d.allow).mock.calls)).not.toContain("203.0.113");
    });

    it("refuses the check as an engine error, before any counter, reuse or engine run, when there is no secret to key the visitor with", async () => {
        const reuse = vi.fn(async () => undefined);
        const d = deps({ hashVisitor: (visitor) => hashVisitor("", visitor), reuse });

        expect(await publicCheck(input, d)).toEqual({ code: "engine_error", ok: false, status: 502 });
        expect(d.allow).not.toHaveBeenCalled();
        expect(reuse).not.toHaveBeenCalled();
        expect(d.check).not.toHaveBeenCalled();
    });

    it("leaves a request with no address under the shared unknown key, as before", async () => {
        const d = deps({ hashVisitor: (visitor) => hashVisitor(SECRET, visitor) });

        await publicCheck({ ...input, ip: undefined }, d);

        expect(d.allow).toHaveBeenCalledWith("pub:h:unknown", PAGE_LIMITS.hourPerVisitor, 3_600_000);
    });
});
