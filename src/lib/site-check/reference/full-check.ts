import { addressPolicyOf } from "@/lib/public-url/url";
import { MIN_STATE_MS, STATE_BUDGET_MS } from "@/lib/site-check/capture/state-budget";
import { withHostLedger } from "@/lib/site-check/host-ledger";
import { areaContext } from "@/lib/site-check/legal-area";
import type { JsonReport } from "@/lib/site-check/report/json";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { effectiveArea } from "@/lib/site-check/rules/area-decisions";
import { runSiteChecks, siteCheckRules } from "@/lib/site-check/run.server";
import { hostWithoutWww } from "@/lib/site-check/scan/scan";
import { createTimeline, measured, noted, withTimeline } from "@/lib/site-check/timeline";
import { browserSteps } from "@/server/browser-steps";
import { AFTER_BROWSER_RESERVE_MS, CHECK_LIMIT_MS, CONSENT_WINDOW_MS } from "@/server/check-limits";
import type { CheckDiagnostics } from "@/server/engine-diagnostics";
import { buildCheckDiagnostics } from "@/server/engine-diagnostics";
import { budgetsAfterBrowser } from "@/server/engine-server";

/**
 * One full check of a site on this machine, the way the engine runs it: the browser steps (four consent states, the accessibility scan, the page speed
 * measurement), then the page loads, every rule group and the report, inside the same budgets (`budgetsAfterBrowser`) and with the same diagnostics. The
 * engine's own server refuses a local address, and the service never builds an address policy, so this entry builds one for the `host:port` pairs of the
 * fixture it is told about and hands it to every step that reaches the site. It composes the steps itself because the engine seals its browser results with a
 * secret that stays inside its process. The link check, the domain lookup and the shop questions are what a free check has too: none.
 */

const SECRET = "fixture-corpus-secret-with-more-than-thirty-two-characters";

interface FullCheck {
    diagnostics: CheckDiagnostics;
    /** Wall time of the whole check, from the start of the browser steps to the finished report. */
    ms: number;
    report: JsonReport;
    /** How often the site was asked for each path during the check; empty when the caller did not give a counter. */
    requests: Record<string, number>;
    startLoaded: boolean;
}

interface FullCheckOptions {
    /** Pages to read from the site's page list besides the pages every check reads. Without it no sample is read. */
    budget?: number | undefined;
    /** The `host:port` pairs the check may reach although they are not public. */
    policy: string[];
    /** The site's own count of the requests it received, to say how often it was asked. */
    requests?: (() => ReadonlyMap<string, number>) | undefined;
}

const runFullCheck = async (origin: string, { budget, policy: entries, requests }: FullCheckOptions): Promise<FullCheck> => {
    const policy = addressPolicyOf(entries);
    const timeline = createTimeline();
    const context = areaContext();

    // The engine's own check runs in a ledger of its own (`defaultCheck`), which holds a site that asked to be left alone back from every step.
    return withHostLedger(async () =>
        withTimeline(timeline, async () => {
            const startedAt = Date.now();
            const browser = await measured("browser-steps", async () => browserSteps(origin, { pinned: [] }, { policy, secret: SECRET }));
            const result = await measured("after-browser", async () => {
                const budgets = budgetsAfterBrowser(startedAt, Date.now());

                noted("budgets", { scanMs: budgets.scanMs, shopMs: budgets.shopMs });

                const summary = await runSiteChecks(origin, {
                    budget,
                    context,
                    fetch: { deadlineMs: budgets.scanMs, policy },
                    pinned: [],
                    rotation: [],
                    secret: SECRET,
                    shopBudgetMs: budgets.shopMs,
                    skipped: browser.skipped,
                    tickets: browser.tickets,
                });
                const report = toJsonReport(
                    buildReport([...summary.findings, ...summary.notTested], {
                        area: effectiveArea(context),
                        locale: "de",
                        pages: summary.pages,
                        pagesChecked: summary.pagesChecked,
                        rules: siteCheckRules,
                        scannedOn: new Date().toISOString().slice(0, 10),
                        services: summary.services,
                        site: summary.site || hostWithoutWww(new URL(origin).hostname),
                    }),
                );

                return { report, startLoaded: summary.startLoaded };
            });
            const ms = Date.now() - startedAt;
            const limits = { AFTER_BROWSER_RESERVE_MS, CHECK_LIMIT_MS, CONSENT_WINDOW_MS, MIN_STATE_MS, STATE_BUDGET_MS };

            return {
                diagnostics: buildCheckDiagnostics(timeline.read(), limits, result.report),
                ms,
                report: result.report,
                requests: Object.fromEntries(requests?.() ?? []),
                startLoaded: result.startLoaded,
            };
        }),
    );
};

export type { FullCheck };
export { runFullCheck };
