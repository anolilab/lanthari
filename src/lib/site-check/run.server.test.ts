import { describe, expect, it, vi } from "vitest";

import { sealAccessibilityTicket } from "@/lib/site-check/a11y/ticket";
import { runBrowserSteps } from "@/lib/site-check/browser-run";
import { sealTicket } from "@/lib/site-check/capture/ticket";
import type { Resolver, Transport, TransportResponse } from "@/lib/site-check/fetch.server";
import type { AreaContext } from "@/lib/site-check/legal-area";
import { areaContext } from "@/lib/site-check/legal-area";
import { sealPerformanceTicket } from "@/lib/site-check/performance/ticket";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { GOOD_INFORMATION, pass, result as ruleResult, scan as accessibilityScan, scanned, skipped } from "@/lib/site-check/rules/a11y/fixture";
import { googleRequest, scenario } from "@/lib/site-check/rules/consent/fixtures";
import { measured, scanOf as performanceScan } from "@/lib/site-check/rules/performance/fixtures";
import { runSiteChecks, siteCheckRules } from "@/lib/site-check/run.server";
import type { ConsentState } from "@/lib/site-check/snapshot";
import { captured, makeSnapshot } from "@/lib/site-check/snapshot-fixture";

const SECRET = "test-secret-with-more-than-thirty-two-characters";
const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

const START = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1><footer><a href="/impressum">Impressum</a></footer></body></html>`;

const transport: Transport = async (request) => {
    const isStart = request.url.href === `${ORIGIN}/`;
    const response: TransportResponse = {
        body: (async function* body() {
            yield Buffer.from(isStart ? START : "");
        })(),
        headers: { "content-type": "text/html; charset=utf-8" },
        status: isStart ? 200 : 404,
    };

    return response;
};

const run = (tickets: Parameters<typeof runSiteChecks>[1]["tickets"]) => runSiteChecks(ORIGIN, { fetch: { resolve, transport }, secret: SECRET, tickets });

/** The groups of a check that is not of a verified domain: the group `ai` is for verified domains only and is not among them. */
const GROUPS = ["accessibility", "consent", "legal-pages", "performance", "seo", "shop", "technical"];

const groupsOf = (result: Awaited<ReturnType<typeof run>>) => new Set([...result.findings, ...result.notTested].map((finding) => finding.group));

describe("runSiteChecks", () => {
    it("runs the search, technical, legal, consent, accessibility, page speed and shop rules, and lists the browser checks as not tested without a browser", async () => {
        const result = await run({});
        const notTested = (group: string) => result.notTested.filter((finding) => finding.group === group);

        expect(result.startLoaded).toBe(true);
        expect(groupsOf(result)).toStrictEqual(new Set(GROUPS));
        expect(notTested("consent").length).toBeGreaterThan(0);
        expect(notTested("consent").every((finding) => finding.values.reason === "browser-unavailable")).toBe(true);
        expect(notTested("accessibility").length).toBeGreaterThan(0);
        expect(notTested("accessibility").find((finding) => finding.ruleId === "a11y-page-not-scanned")?.values.reason).toBe("browser-unavailable");
        expect(notTested("performance").map((finding) => [finding.ruleId, finding.values.reason])).toStrictEqual([
            ["performance-page-not-measured", "browser-unavailable"],
        ]);
        expect(result.findings.filter((finding) => finding.group === "performance")).toStrictEqual([]);
    });

    it("judges the page speed measurement a ticket carries, and says why a measurement is missing", async () => {
        const ticket = sealPerformanceTicket(SECRET, ORIGIN, performanceScan(measured({ lcp: 4500 }, "/"))) ?? "";
        const judged = await runSiteChecks(ORIGIN, { fetch: { resolve, transport }, secret: SECRET, tickets: { performance: ticket } });
        const skipped = await runSiteChecks(ORIGIN, { fetch: { resolve, transport }, secret: SECRET, skipped: { performance: "busy" }, tickets: {} });
        const group = (result: typeof judged) => [...result.findings, ...result.notTested].filter((finding) => finding.group === "performance");

        expect(ticket).not.toBe("");
        expect(group(judged).map((finding) => [finding.ruleId, finding.state, finding.severity])).toStrictEqual([["performance-lcp-slow", "found", "high"]]);
        expect(group(skipped).map((finding) => [finding.state, finding.values.reason])).toStrictEqual([["not-tested", "busy"]]);
    });

    it("has a rule for every group, so a group left out of the rule list fails here", () => {
        expect(new Set(siteCheckRules.map((rule) => rule.group))).toStrictEqual(new Set([...GROUPS, "ai"]));
    });

    it("reports a site that is no shop as not applicable for the shop rules, and checks them when the owner says contracts are made online", async () => {
        const shopResults = async (shop: Parameters<typeof runSiteChecks>[1]["shop"]) => {
            const result = await runSiteChecks(ORIGIN, { fetch: { resolve, transport }, secret: SECRET, shop, tickets: {} });

            return [...result.findings, ...result.notTested].filter((finding) => finding.group === "shop");
        };
        const withoutAnswers = await shopResults(undefined);
        const withAnswers = await shopResults({ concludesOnline: "yes" });

        expect(withoutAnswers.length).toBeGreaterThan(0);
        expect(withoutAnswers.every((finding) => finding.state === "not-applicable" && finding.values.reason === "no-shop")).toBe(true);
        expect(withAnswers.some((finding) => finding.values.reason !== "no-shop")).toBe(true);
    });

    it("reports an overlay widget that the start page loads, with no browser, and none for a page without one", async () => {
        const widget = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1><footer><a href="/impressum">Impressum</a></footer><script src="https://cdn.userway.org/widget.js" data-account="X"></script></body></html>`;
        const withWidget: Transport = async (request) => {
            const isStart = request.url.href === `${ORIGIN}/`;

            return {
                body: (async function* body() {
                    yield Buffer.from(isStart ? widget : "");
                })(),
                headers: { "content-type": "text/html; charset=utf-8" },
                status: isStart ? 200 : 404,
            };
        };
        const overlay = (result: Awaited<ReturnType<typeof run>>) => result.findings.filter((finding) => finding.ruleId === "a11y-overlay-widget");
        const found = await runSiteChecks(ORIGIN, { fetch: { resolve, transport: withWidget }, secret: SECRET, tickets: {} });

        expect(overlay(found).map((finding) => [finding.state, finding.severity, finding.values.vendor])).toStrictEqual([["found", "low", "UserWay"]]);
        // Without a browser the start page was not captured before a click, so a page without a widget in its source is not a page without one.
        const none = [...(await run({})).notTested].filter((finding) => finding.ruleId === "a11y-overlay-widget");

        expect(overlay(await run({}))).toStrictEqual([]);
        expect(none.map((finding) => [finding.state, finding.values.reason])).toStrictEqual([["not-tested", "browser-unavailable"]]);
    });

    it("judges the accessibility scan a ticket carries", async () => {
        const scan = accessibilityScan([scanned("/", "start", { baseline: pass({ violations: [ruleResult("image-alt", "critical")] }) })]);
        const accessibility = sealAccessibilityTicket(SECRET, ORIGIN, scan) ?? "";
        const result = await runSiteChecks(ORIGIN, { fetch: { resolve, transport }, secret: SECRET, tickets: { accessibility } });
        const group = [...result.findings, ...result.notTested].filter((finding) => finding.group === "accessibility");

        expect(accessibility).not.toBe("");
        expect(group.some((finding) => finding.ruleId === "a11y-violation" && finding.state === "found")).toBe(true);
        expect(group.some((finding) => finding.ruleId === "a11y-page-not-scanned" && finding.values.reason === "browser-unavailable")).toBe(false);
    });

    describe("with the pages of accessibility batches", () => {
        const withProbes = {
            focus: {
                hidden: { count: 0, selectors: [] },
                jumps: { count: 0, selectors: [] },
                notVisible: { count: 0, selectors: [] },
                presses: 5,
                state: "done" as const,
                trap: undefined,
            },
            reflow: { elements: { count: 1, selectors: ["div.wide"] }, overflows: true, state: "done" as const },
            spacing: { clipped: { count: 0, selectors: [] }, state: "done" as const },
        };
        const violating = (path: string, id = "image-alt") => scanned(path, "rotation", { baseline: pass({ violations: [ruleResult(id, "serious")] }) });
        const sample = accessibilityScan([scanned("/", "start", { probes: withProbes }), scanned("/kontakt", "contact")], { information: GOOD_INFORMATION });
        const runWith = async (scan: Parameters<typeof accessibilityScan>[0] | undefined, a11yPages: Parameters<typeof runSiteChecks>[1]["a11yPages"]) => {
            const accessibility =
                scan === undefined ? undefined : sealAccessibilityTicket(SECRET, ORIGIN, accessibilityScan(scan, { information: GOOD_INFORMATION }));

            return runSiteChecks(ORIGIN, {
                a11yPages,
                budget: 5,
                fetch: { resolve, transport },
                secret: SECRET,
                tickets: accessibility === undefined ? {} : { accessibility },
            });
        };
        const all = (result: Awaited<ReturnType<typeof run>>) => [...result.findings, ...result.notTested];

        it("judges the pages of the batches with the sample's, in the order given, and keeps the sample's page when a batch has the same address", async () => {
            const result = await runWith(sample.pages, [violating("/b"), violating("/a"), violating("/kontakt/")]);
            const violation = result.findings.find((finding) => finding.ruleId === "a11y-violation");

            // /kontakt is the sample's page and has no finding: the batch's page of the same address is not judged.
            expect(violation?.values).toMatchObject({ pages: 2, url: `${ORIGIN}/b` });
        });

        it("reports nothing about the information page because of a batch, which has no facts about it", async () => {
            const alone = await runWith(sample.pages, undefined);
            const joined = await runWith(sample.pages, [violating("/b"), skipped("/c", "rotation", "deadline")]);
            const informationOf = (result: Awaited<ReturnType<typeof run>>) =>
                all(result)
                    .filter((finding) => finding.ruleId.startsWith("a11y-info-page"))
                    .map((finding) => finding.ruleId);

            expect(informationOf(joined)).toStrictEqual(informationOf(alone));
            expect(informationOf(joined)).not.toContain("a11y-info-page-missing");
        });

        it("does not take a page of a batch for the information page, even at its address", async () => {
            // The sample did not scan the information page (it is not among its pages), and a batch supplies it with a violation.
            const lacking = sample.pages.slice(0, 1);
            const alone = await runWith(lacking, undefined);
            const joined = await runWith(lacking, [violating("/barrierefreiheit")]);
            const informationOf = (result: Awaited<ReturnType<typeof run>>) =>
                all(result)
                    .filter((finding) => finding.ruleId.startsWith("a11y-info-page"))
                    .map((finding) => [finding.ruleId, finding.state]);

            expect(informationOf(alone).length).toBeGreaterThan(0);
            expect(informationOf(joined)).toStrictEqual(informationOf(alone));
            expect(joined.findings.some((finding) => finding.ruleId === "a11y-violation")).toBe(true);
        });

        it("lists as judged for the probe rules only the pages whose probes ran, so a probe finding on a page of a batch carries over", async () => {
            const result = await runWith(sample.pages, [violating("/b")]);

            expect(result.inventory?.ruleJudged?.["a11y-reflow-horizontal-scroll"]).toStrictEqual([`${ORIGIN}/`]);
            expect(result.inventory?.ruleJudged?.["a11y-focus-trap"]).toStrictEqual([`${ORIGIN}/`]);
            expect(result.findings.filter((finding) => finding.ruleId === "a11y-reflow-horizontal-scroll").map((finding) => finding.page)).toStrictEqual([
                `${ORIGIN}/`,
            ]);
        });

        it("lists the pages the accessibility scan scanned, the sample's and the batches', and none the scan did not reach", async () => {
            const result = await runWith([...sample.pages, skipped("/lost", "rotation", "deadline")], [violating("/b"), skipped("/c", "rotation", "deadline")]);

            expect(result.inventory?.a11yScanned).toStrictEqual([`${ORIGIN}/`, `${ORIGIN}/kontakt`, `${ORIGIN}/b`]);
            expect(result.inventory?.ruleJudged).not.toHaveProperty("a11y-scanned");
        });

        it("anchors a finding that is on batch pages by its rule, whatever page of whatever batch fails first, and a finding on the sample's page keeps its anchor", async () => {
            const anchorOf = async (scan: Parameters<typeof runWith>[0], a11yPages: Parameters<typeof runWith>[1]) => {
                const result = await runWith(scan, a11yPages);
                const model = buildReport([...result.findings, ...result.notTested], {
                    locale: "de",
                    pagesChecked: result.pagesChecked,
                    rules: siteCheckRules,
                    scannedOn: "2026-12-12",
                    site: result.site,
                });

                return toJsonReport(model).findings.find((finding) => finding.ruleId === "a11y-violation")?.anchor;
            };
            const onBatch = await anchorOf(sample.pages, [violating("/b"), violating("/c")]);
            const sampleWithViolation = [
                scanned("/", "start", { baseline: pass({ violations: [ruleResult("image-alt", "serious")] }) }),
                scanned("/kontakt", "contact"),
            ];

            expect(onBatch).toBe("a11y-violation|image-alt");
            expect(await anchorOf(sample.pages, [violating("/b")])).toBe(onBatch);
            expect(await anchorOf(sample.pages, [violating("/c")])).toBe(onBatch);
            expect(await anchorOf(sampleWithViolation, [violating("/b")])).toBe(onBatch);
            expect(await anchorOf(sampleWithViolation, [violating("/c"), violating("/b")])).toBe(onBatch);
        });

        it("lists no scanned pages when the scan did not run, so the service keeps a finding about places open", async () => {
            const result = await runWith(undefined, [violating("/b")]);

            expect(result.inventory).not.toHaveProperty("a11yScanned");
            expect(result.inventory?.ruleJudged).not.toHaveProperty("a11y-scanned");
        });

        it("judges no page of a batch when the sample's scan did not come", async () => {
            const result = await runWith(undefined, [violating("/b")]);

            expect(all(result).filter((finding) => JSON.stringify(finding.values).includes("/b"))).toStrictEqual([]);
            expect(all(result).some((finding) => finding.ruleId === "a11y-violation")).toBe(false);
            expect(all(result).find((finding) => finding.ruleId === "a11y-page-not-scanned")?.values.reason).toBe("browser-unavailable");
        });
    });

    it("writes the reason a browser step was skipped into the report, its JSON and the not-tested list, not no browser", async () => {
        const result = await runSiteChecks(ORIGIN, {
            fetch: { resolve, transport },
            secret: SECRET,
            skipped: { accept: "busy", accessibility: "rate-limited", none: "too-large" },
            tickets: {},
        });
        const model = buildReport([...result.findings, ...result.notTested], {
            locale: "de",
            pagesChecked: result.pagesChecked,
            rules: siteCheckRules,
            scannedOn: "2026-11-28",
            site: result.site,
        });
        const reasons = (ruleIds: string[]) => new Set(model.notTested.filter((item) => ruleIds.includes(item.ruleId)).map((item) => item.reasonCode));
        const consentReasons = new Set(result.notTested.filter((finding) => finding.group === "consent").map((finding) => finding.values.reason));

        expect(reasons(["a11y-page-not-scanned"])).toStrictEqual(new Set(["rate-limited"]));
        expect(consentReasons).toStrictEqual(new Set(["browser-unavailable", "busy", "too-large"]));
        expect(model.notTested.find((item) => item.reasonCode === "rate-limited")?.reason[0]?.value).toContain("wegen zu vieler Anfragen abgewiesen");
        expect(toJsonReport(model).notTested.some((item) => item.reasonCode === "busy")).toBe(true);
    });

    it("gives the rules that read the consent capture the reason the start page state was not captured, not 'no browser'", async () => {
        const result = await runSiteChecks(ORIGIN, {
            fetch: { resolve, transport },
            secret: SECRET,
            skipped: { accept: "redirects", gpc: "redirects", none: "redirects", reject: "redirects" },
            tickets: {},
        });
        const legalReasons = new Set(
            result.notTested.filter((finding) => finding.ruleId.startsWith("legal-privacy-service")).map((finding) => finding.values.reason),
        );

        expect(legalReasons).toStrictEqual(new Set(["redirects"]));
    });

    it("says the start page did not load, not that no browser was available, when the scan could not read the start page", async () => {
        // What the visitor's page does with the answers of the server functions, then what the check does with its result.
        const { skipped } = await runBrowserSteps(
            async (step) => (step === "accessibility" ? { error: "load_failed", ok: false } : { error: "browser_unavailable", ok: false }),
            () => undefined,
        );
        const result = await runSiteChecks(ORIGIN, { fetch: { resolve, transport }, secret: SECRET, skipped, tickets: {} });
        const model = buildReport([...result.findings, ...result.notTested], {
            locale: "de",
            pagesChecked: result.pagesChecked,
            rules: siteCheckRules,
            scannedOn: "2026-11-28",
            site: result.site,
        });
        const reasons = new Set(model.notTested.filter((item) => item.ruleId === "a11y-page-not-scanned").map((item) => item.reasonCode));

        expect(reasons).toStrictEqual(new Set(["start-page"]));
        expect(toJsonReport(model).notTested.some((item) => item.reasonCode === "browser-unavailable" && item.ruleId === "a11y-page-not-scanned")).toBe(false);
    });

    it("does not use an accessibility scan of another site or one made with another key", async () => {
        const scan = accessibilityScan([scanned("/", "start")]);
        const otherSite = accessibilityScan([scanned("/", "start", { url: "https://other.test/" })]);
        const reasons = async (accessibility: string) => {
            const result = await runSiteChecks(ORIGIN, { fetch: { resolve, transport }, secret: SECRET, tickets: { accessibility } });

            return new Set(result.notTested.filter((finding) => finding.ruleId === "a11y-page-not-scanned").map((finding) => finding.values.reason));
        };

        await expect(reasons(sealAccessibilityTicket(SECRET, ORIGIN, otherSite) ?? "")).resolves.toStrictEqual(new Set(["site-differs"]));
        await expect(reasons(sealAccessibilityTicket("another-secret-with-more-than-thirty-two", ORIGIN, scan) ?? "")).resolves.toStrictEqual(
            new Set(["browser-unavailable"]),
        );
    });

    it("gives every result a message in the rule list, so the report can be built", async () => {
        const result = await run({});

        expect(() =>
            buildReport([...result.findings, ...result.notTested], {
                locale: "de",
                pagesChecked: result.pagesChecked,
                rules: siteCheckRules,
                scannedOn: "2026-11-28",
                site: result.site,
            }),
        ).not.toThrow();
    });

    it("has a message for every rule id of the search and technical group too, the HSTS and Integrity-Policy rules among them", () => {
        const ids = new Set(siteCheckRules.map((rule) => rule.id));

        for (const id of ["technical-hsts-preload-possible", "technical-integrity-policy-missing"]) {
            expect(ids.has(id), id).toBe(true);
        }
    });

    it("does not use a capture the browser made on another site than the one the loader reached", async () => {
        const seal = (state: ConsentState) =>
            sealTicket(SECRET, ORIGIN, { banner: { isRecognised: true }, capture: captured(state, [makeSnapshot({ state, url: "https://other.test/" })]) });
        const result = await run({ accept: seal("accept"), gpc: seal("gpc"), none: seal("none"), reject: seal("reject") });
        const reasons = new Set(result.notTested.filter((finding) => finding.group === "consent").map((finding) => finding.values.reason));

        expect(reasons).toStrictEqual(new Set(["site-differs"]));
    });

    it("uses a capture of the same site", async () => {
        const seal = (state: ConsentState) =>
            sealTicket(SECRET, ORIGIN, { banner: { isRecognised: true }, capture: captured(state, [makeSnapshot({ state, url: `${ORIGIN}/` })]) });
        const result = await run({ accept: seal("accept"), gpc: seal("gpc"), none: seal("none"), reject: seal("reject") });
        const reasons = new Set(result.notTested.filter((finding) => finding.group === "consent").map((finding) => finding.values.reason));

        expect(reasons.has("site-differs")).toBe(false);
        expect(reasons.has("browser-unavailable")).toBe(false);
    });
});

describe("runSiteChecks lookups", () => {
    const day = 24 * 60 * 60 * 1000;
    const inDays = (days: number): string => new Date(Date.now() + days * day).toISOString();
    const certificate = { issuer: "Example CA", validFrom: inDays(-80), validTo: inDays(5) };
    const expiresOn = inDays(40);
    const withCertificate: Transport = async (request) => {
        const response = await transport(request);

        return request.url.href === `${ORIGIN}/` ? { ...response, certificate } : response;
    };
    const lookups: string[] = [];
    const domainExpiry = async (host: string) => {
        lookups.push(host);

        return { domain: host, expiresOn, status: "found" } as const;
    };

    it("makes no domain lookup unless it is given one, so the public check never asks a registry, and judges the certificate of the start page either way", async () => {
        const requested = vi.spyOn(globalThis, "fetch");
        const publicRun = await runSiteChecks(ORIGIN, { fetch: { resolve, transport: withCertificate }, secret: SECRET, tickets: {} });

        expect(requested).not.toHaveBeenCalled();
        expect(lookups).toStrictEqual([]);
        expect(publicRun.findings.some((finding) => finding.ruleId === "technical-domain-expiry")).toBe(false);
        expect(publicRun.findings.some((finding) => finding.ruleId.startsWith("technical-certificate-expiry"))).toBe(true);

        requested.mockRestore();

        const serviceRun = await runSiteChecks(ORIGIN, { domainExpiry, fetch: { resolve, transport: withCertificate }, secret: SECRET, tickets: {} });

        expect(lookups).toStrictEqual(["example.test"]);
        expect(serviceRun.findings.find((finding) => finding.ruleId === "technical-domain-expiry")).toMatchObject({
            severity: "medium",
            values: { date: expiresOn.slice(0, 10) },
        });
    });

    it("reports a failed lookup as not tested and still finishes the run", async () => {
        const failing = async (host: string) => ({ domain: host, reason: "timeout", status: "failed" }) as const;
        const result = await runSiteChecks(ORIGIN, { domainExpiry: failing, fetch: { resolve, transport }, secret: SECRET, tickets: {} });

        expect(result.startLoaded).toBe(true);
        expect(result.notTested.find((finding) => finding.ruleId === "technical-domain-expiry")?.values.reason).toBe("lookup-failed");
    });
});

describe("runSiteChecks mail records", () => {
    const asked: string[] = [];
    const dns = {
        resolveMx: async (name: string) => {
            asked.push(`MX ${name}`);

            return [{ exchange: "mail.example.test" }];
        },
        resolveTxt: async (name: string) => {
            asked.push(`TXT ${name}`);

            return name.startsWith("_dmarc.") ? [["v=DMARC1; p=none"]] : [["v=spf1 -all"]];
        },
    };
    const mailFindings = (result: Awaited<ReturnType<typeof run>>) =>
        result.findings
            .filter((finding) => ["technical-dmarc", "technical-mail", "technical-spf"].some((prefix) => finding.ruleId.startsWith(prefix)))
            .map((finding) => finding.ruleId);

    it("reads the mail records of the domain through the client it is given, and judges them", async () => {
        const result = await runSiteChecks(ORIGIN, { dns, fetch: { resolve, transport }, secret: SECRET, tickets: {} });

        expect(asked).toHaveLength(5);
        expect(asked).toStrictEqual(
            expect.arrayContaining([
                "MX example.test",
                "TXT _dmarc.example.test",
                "TXT example.test",
                "TXT _mta-sts.example.test",
                "TXT _smtp._tls.example.test",
            ]),
        );
        expect(mailFindings(result)).toStrictEqual(["technical-dmarc-none"]);
    });

    it("never asks the system's DNS about a reserved test name, so a run without a client makes no DNS request here", async () => {
        const result = await run({});

        expect(mailFindings(result)).toStrictEqual([]);
    });
});

describe("runSiteChecks domain records", () => {
    const dns = (caa: (name: string) => Promise<string[]>) => {
        return {
            resolveCaa: caa,
            resolveMx: async () => [],
            resolveTxt: async () => {
                throw Object.assign(new Error("ENODATA"), { code: "ENODATA" });
            },
        };
    };
    const found = (result: Awaited<ReturnType<typeof run>>) =>
        result.findings.filter((finding) => finding.ruleId.startsWith("technical-caa")).map((finding) => [finding.ruleId, finding.state]);

    it("reads the CAA records through the client it is given and reports a domain without any", async () => {
        const result = await runSiteChecks(ORIGIN, {
            dns: dns(async () => {
                throw Object.assign(new Error("ENODATA"), { code: "ENODATA" });
            }),
            fetch: { resolve, transport },
            secret: SECRET,
            tickets: {},
        });

        expect(found(result)).toStrictEqual([["technical-caa-missing", "found"]]);
    });

    it("reports a domain with a CAA record as ok, and a lookup that failed as not tested", async () => {
        const present = await runSiteChecks(ORIGIN, {
            dns: dns(async () => ['0 issue "ca.example"']),
            fetch: { resolve, transport },
            secret: SECRET,
            tickets: {},
        });
        const failed = await runSiteChecks(ORIGIN, {
            dns: dns(async () => {
                throw Object.assign(new Error("ESERVFAIL"), { code: "ESERVFAIL" });
            }),
            fetch: { resolve, transport },
            secret: SECRET,
            tickets: {},
        });

        expect(found(present)).toStrictEqual([["technical-caa-ok", "ok"]]);
        expect(found(failed)).toStrictEqual([]);
        expect(failed.notTested.find((finding) => finding.ruleId === "technical-caa-missing")?.values.reason).toBe("lookup-failed");
    });
});

describe("a report with lookups that gave no answer", () => {
    const failed = { reason: "timeout", status: "failed" } as const;
    const dns = {
        resolveMx: async () => {
            throw Object.assign(new Error("ETIMEOUT"), { code: "ETIMEOUT" });
        },
        resolveTxt: async () => {
            throw Object.assign(new Error("ETIMEOUT"), { code: "ETIMEOUT" });
        },
    };

    it("lists the lookup in both languages with the text of its reason, and does not fail", async () => {
        const result = await runSiteChecks(ORIGIN, {
            dns,
            domainExpiry: async (host) => {
                return { ...failed, domain: host };
            },
            fetch: { resolve, transport },
            secret: SECRET,
            tickets: {},
        });

        for (const locale of ["de", "en"] as const) {
            const model = buildReport([...result.findings, ...result.notTested], {
                locale,
                pagesChecked: result.pagesChecked,
                rules: siteCheckRules,
                scannedOn: "2026-12-05",
                site: result.site,
            });
            const gaps = model.notTested.filter((item) => item.reasonCode === "lookup-failed");

            expect(gaps.map((item) => item.ruleId)).toStrictEqual(expect.arrayContaining(["technical-domain-expiry", "technical-spf-missing"]));
            expect(gaps).toHaveLength(2);
            expect(gaps[0]?.reason.map((segment) => segment.value).join("")).toContain(locale === "de" ? "Abfrage" : "lookup");
        }
    });
});

describe("the Google consent signal through a ticket", () => {
    it("survives the sealing of the capture and is judged by the rules of a run", async () => {
        const capture = scenario([["reject", "after-click", { requests: [googleRequest("G111", "after-click")] }]]);
        const seal = (state: ConsentState) => sealTicket(SECRET, ORIGIN, { banner: capture.banner, capture: capture.states[state] });
        const result = await run({ accept: seal("accept"), gpc: seal("gpc"), none: seal("none"), reject: seal("reject") });
        const found = result.findings.find((finding) => finding.ruleId === "consent-google-consent-after-reject");

        expect(found).toMatchObject({ severity: "high", values: { gcs: "G111", host: "region1.google-analytics.com" } });
    });
});

/* eslint-disable unicorn/prefer-https -- one test page loads a script over plain http */
describe("runSiteChecks link check", () => {
    const LINKED_START = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1><a href="/weg">weg</a><a href="https://elsewhere.test/seite">fremd</a><script src="http://cdn.example.test/app.js"></script></body></html>`;
    const requests: string[] = [];
    const linking: Transport = async (request) => {
        requests.push(`${request.method} ${request.url.href}`);

        const isStart = request.url.href === `${ORIGIN}/`;
        const response: TransportResponse = {
            body: (async function* body() {
                yield Buffer.from(isStart ? LINKED_START : "");
            })(),
            headers: { "content-type": "text/html; charset=utf-8" },
            status: isStart || request.url.pathname === "/robots.txt" ? 200 : 404,
        };

        return response;
    };
    const linkRequests = (): string[] => requests.filter((request) => request.includes("/weg") || request.includes("elsewhere.test"));

    it("asks for no address a page links to unless it is given the link check, so the public check never does, and still reports mixed content", async () => {
        requests.length = 0;

        const publicRun = await runSiteChecks(ORIGIN, { fetch: { resolve, transport: linking }, secret: SECRET, tickets: {} });

        expect(linkRequests()).toStrictEqual([]);
        expect(publicRun.findings.some((finding) => finding.ruleId === "seo-broken-links")).toBe(false);
        expect(publicRun.findings.some((finding) => finding.ruleId === "seo-links-checked")).toBe(false);
        expect(publicRun.findings.find((finding) => finding.ruleId === "technical-mixed-content")).toMatchObject({ severity: "high" });
    });

    it("asks for them in a service run, reports the page with a link that leads nowhere and judges the page's links", async () => {
        requests.length = 0;

        const result = await runSiteChecks(ORIGIN, { fetch: { resolve, transport: linking }, links: {}, secret: SECRET, tickets: {} });

        expect(linkRequests()).toHaveLength(3);
        expect(linkRequests()).toContain("HEAD https://elsewhere.test/seite");
        expect(linkRequests()).toContain("GET https://elsewhere.test/robots.txt");
        expect(linkRequests()).toContain(`HEAD ${ORIGIN}/weg`);

        const broken = result.findings.find((finding) => finding.ruleId === "seo-broken-links");

        expect(broken).toMatchObject({ page: `${ORIGIN}/#links`, severity: "medium" });
        expect(result.findings.some((finding) => finding.ruleId === "seo-links-checked")).toBe(true);
    });
});

describe("runSiteChecks mixed content the browser saw", () => {
    const sealed = (mixedContent: { kind: "img" | "script"; url: string }[] | undefined, url = `${ORIGIN}/`) =>
        sealTicket(SECRET, ORIGIN, { banner: { isRecognised: true }, capture: captured("none", [makeSnapshot({ mixedContent, url })]) }) ?? "";
    const found = (result: Awaited<ReturnType<typeof run>>) => result.findings.find((finding) => finding.ruleId === "technical-mixed-content");

    it("reports what the browser saw load over http on the start page, also for the free check, which runs the same way", async () => {
        const result = await run({ none: sealed([{ kind: "script", url: "http://cdn.example.test/late.js" }]) });

        expect(found(result)).toMatchObject({
            page: `${ORIGIN}/`,
            severity: "high",
            values: { browser: 1, count: 1, items: "script http://cdn.example.test/late.js (browser)" },
        });
    });

    it("says nothing when the browser saw none, or saw another page than the one the loader read", async () => {
        expect(found(await run({ none: sealed([]) }))).toBeUndefined();
        expect(found(await run({ none: sealed(undefined) }))).toBeUndefined();
        expect(found(await run({ none: sealed([{ kind: "script", url: "http://cdn.example.test/late.js" }], `${ORIGIN}/other`) }))).toBeUndefined();
    });
});

describe("runSiteChecks and the time of the shop pages", () => {
    it("loads the shop pages for no longer than the budget it is given, even when the shop's pages never answer", async () => {
        const shopStart = `<!doctype html><html lang="de"><head><title>Shop</title></head><body><h1>Shop</h1><a href="/warenkorb">Warenkorb</a><a href="/kasse">Zur Kasse</a><a href="/produkt/stuhl">Stuhl</a><a href="/agb">AGB</a></body></html>`;
        const requested: string[] = [];
        const hanging: Transport = async (request) => {
            requested.push(request.url.pathname);

            if (request.url.pathname === "/") {
                return {
                    body: (async function* body() {
                        yield Buffer.from(shopStart);
                    })(),
                    headers: { "content-type": "text/html; charset=utf-8" },
                    status: 200,
                };
            }

            if (request.url.pathname === "/robots.txt") {
                return transport(request);
            }

            return new Promise<TransportResponse>((_resolve, reject) => {
                request.signal.addEventListener("abort", () => {
                    reject(request.signal.reason instanceof Error ? request.signal.reason : new Error("aborted"));
                });
            });
        };
        const startedAt = Date.now();

        await runSiteChecks(ORIGIN, {
            fetch: { deadlineMs: 300, resolve, transport: hanging },
            secret: SECRET,
            shop: { concludesOnline: "yes" },
            shopBudgetMs: 150,
            tickets: {},
        });

        expect(requested.some((path) => path !== "/" && path !== "/robots.txt")).toBe(true);
        expect(Date.now() - startedAt).toBeLessThan(5000);
    }, 20_000);
    describe("with a legal area", () => {
        const withArea = async (area: AreaContext["area"] | undefined) => {
            const result = await runSiteChecks(ORIGIN, {
                context: areaContext({ area }),
                fetch: { resolve, transport },
                secret: SECRET,
                shop: { concludesOnline: "yes" },
                tickets: {},
            });
            const stateOf = (ruleId: string) => [...result.findings, ...result.notTested].find((finding) => finding.ruleId === ruleId)?.state;

            return { result, stateOf };
        };

        it("checks a site as before when it has no area or the area is Germany", async () => {
            const [without, germany] = await Promise.all([withArea(undefined), withArea("de")]);

            expect(germany.result.findings).toStrictEqual(without.result.findings);
            expect(germany.result.notTested).toStrictEqual(without.result.notTested);
            expect(without.result.notTested.some((finding) => finding.values.reason === "law-elsewhere")).toBe(false);
        });

        it.each(["at", "ch"] as const)(
            "reports the German-only rules as not applicable for %s, with the area, and still runs the technical ones",
            async (area) => {
                const { result, stateOf } = await withArea(area);
                const left = result.notTested.filter((finding) => finding.values.reason === "law-elsewhere");

                expect(stateOf("legal-imprint-link-not-found")).toBe("not-applicable");
                expect(stateOf("shop-withdrawal-page-missing")).toBe("not-applicable");
                expect(stateOf("consent-storage-before-click")).toBe("not-applicable");
                expect(stateOf("technical-http-not-redirected")).not.toBe("not-applicable");
                expect(stateOf("seo-title-missing")).not.toBe("not-applicable");
                expect(left.length).toBeGreaterThan(0);
                expect(left.every((finding) => finding.state === "not-applicable" && finding.values.area === area)).toBe(true);
            },
        );

        it("reads the controller's four-digit postcode in the privacy policy of an Austrian site, and its five-digit one only for a German site", async () => {
            const policy = `<!doctype html><html lang="de"><head><title>Datenschutz</title></head><body><main><h1>Datenschutzerklärung</h1><p>Verantwortlich ist die Muster GmbH, Hauptstraße 5, 1010 Wien. Wir verarbeiten Daten nur, soweit das für den Betrieb dieser Seite nötig ist, und geben sie nicht an Dritte weiter.</p></main></body></html>`;
            const withPolicy: Transport = async (request) => {
                const path = request.url.pathname;
                const html =
                    path === "/" ? START.replace("</footer>", `<a href="/datenschutz">Datenschutz</a></footer>`) : path === "/datenschutz" ? policy : "";

                return {
                    body: (async function* body() {
                        yield Buffer.from(html);
                    })(),
                    headers: { "content-type": "text/html; charset=utf-8" },
                    status: html === "" ? 404 : 200,
                };
            };
            const stateOf = async (area: "at" | "de") => {
                const result = await runSiteChecks(ORIGIN, {
                    context: areaContext({ area }),
                    fetch: { resolve, transport: withPolicy },
                    secret: SECRET,
                    shop: { concludesOnline: "yes" },
                    tickets: {},
                });

                return [...result.findings, ...result.notTested].find((finding) => finding.ruleId === "legal-privacy-controller-missing")?.state;
            };

            await expect(stateOf("at")).resolves.toBeUndefined();
            await expect(stateOf("de")).resolves.toBe("not-found-by-text-search");
        });

        it("words the left-out rules in the report in the site's language", async () => {
            const { result } = await withArea("at");

            for (const locale of ["de", "en"] as const) {
                const report = buildReport([...result.findings, ...result.notTested], {
                    locale,
                    pagesChecked: result.pagesChecked,
                    rules: siteCheckRules,
                    scannedOn: "2026-12-13",
                    site: result.site,
                });
                const left = report.notTested.filter((item) => item.reasonCode === "law-elsewhere");

                expect(left.length).toBeGreaterThan(0);
                expect(
                    left.every((item) =>
                        item.reason
                            .map((segment) => segment.value)
                            .join("")
                            .includes(locale === "de" ? "Österreich" : "Austria"),
                    ),
                ).toBe(true);
            }
        });
    });
});

describe("runSiteChecks text the browser saw", () => {
    const SHELL = `<!doctype html><html lang="de"><head><title>App</title><script src="/app.js"></script></head><body><div id="root"></div></body></html>`;
    const shellTransport: Transport = async (request) => {
        const isStart = request.url.href === `${ORIGIN}/`;
        const response: TransportResponse = {
            body: (async function* body() {
                yield Buffer.from(isStart ? SHELL : "");
            })(),
            headers: { "content-type": "text/html; charset=utf-8" },
            status: isStart ? 200 : 404,
        };

        return response;
    };
    const sealed = (textLength: number | undefined) =>
        sealTicket(SECRET, ORIGIN, { banner: { isRecognised: true }, capture: captured("none", [makeSnapshot({ textLength, url: `${ORIGIN}/` })]) }) ?? "";
    const verified = async (textLength: number | undefined) =>
        runSiteChecks(ORIGIN, { exposedFiles: true, fetch: { resolve, transport: shellTransport }, secret: SECRET, tickets: { none: sealed(textLength) } });
    const row = (result: Awaited<ReturnType<typeof verified>>) =>
        [...result.findings, ...result.notTested].find((finding) => finding.ruleId === "ai-text-needs-script");

    it("carries the length of the text through the sealed capture to the rule, for a verified check", async () => {
        expect(row(await verified(3000))).toMatchObject({ page: `${ORIGIN}/`, state: "found", values: { browserLength: 3000 } });
    });

    it("says not tested when the capture holds no length, and finds nothing when the browser saw little", async () => {
        expect(row(await verified(undefined))).toMatchObject({ state: "not-tested", values: { reason: "page-not-read" } });
        expect(row(await verified(50))).toBeUndefined();
    });

    it("gives a check that is not of a verified domain no row of the rule", async () => {
        const result = await runSiteChecks(ORIGIN, { fetch: { resolve, transport: shellTransport }, secret: SECRET, tickets: { none: sealed(3000) } });

        expect([...result.findings, ...result.notTested].filter((finding) => finding.group === "ai")).toStrictEqual([]);
    });
});
