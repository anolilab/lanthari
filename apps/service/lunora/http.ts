import { readWebhookBody, webhookResponse } from "@lunora/payment";
import { httpAction, httpRouter } from "lunorash/server";

import ssr from "@tanstack/react-start/server-entry";
import { env } from "cloudflare:workers";

import { api } from "./_generated/api";
import { internal } from "./_generated/internal";
import type { Branding } from "./lib/logo";
import { handleUnsubscribe, REPORT_COPY, REPORT_PURPOSE, RESULT_COPY, RESULT_PURPOSE } from "./lib/unsubscribe";
import { consoleLog, COUNT_WAIT_MS, countSafely } from "./lib/count-event";
import { logFailure } from "./lib/failure";
import { blockedOf, readSnapshot, reuseOf, saveOf } from "./lib/check-snapshots";
import { callHttpEngine } from "./lib/engine";
import { readEngineLink, warmEngineLink } from "./lib/engine-link";
import { readEnv } from "./lib/env";
import { checkOriginOf } from "./lib/check-origin";
import { publicCheck, publicCheckLocale } from "./lib/public-check";
import { hashVisitor } from "./lib/visitor-hash";
import { readToken } from "./lib/share-token";
import { reportEvidence } from "./lib/evidence-route";
import { reportShot, sharedShot } from "./lib/shot-routes";
import { shotsBucketOf } from "./lib/shots";
import { hostnameOf, verifyTurnstile } from "./lib/turnstile";
import type { DevPaymentEnv } from "./payment/dev-provider";
import type { McpAuthEnv } from "./mcp/catalog";
import { MCP_PATH } from "./mcp/catalog";
import { DOMAIN_PROOF_PATH, domainProofResponse } from "./mcp/domain-proof";
import { serverCardResponse, SERVER_CARD_PATH } from "./mcp/server-card";
import { API_CATALOG_PATH, apiCatalogResponse } from "./api/catalog";
import { openApiDocument } from "./api/openapi";
import { getFindings, getRun, listSites, notFound, startRun } from "./api/routes";
import { planById } from "./plans";
import { mcpRequest } from "./mcp/route";

const app = httpRouter();

/**
 * The provider's webhook. Answer with `webhookResponse(result)` and never
 * `Response.json(result)`: only the JSON payload crosses the `runAction`
 * boundary, so the status has to be re-applied here. Without it, an orphaned
 * (out-of-order) event's deliberate 500 becomes a 200, the provider never
 * retries it, and that update is lost for good.
 *
 * Every header any adapter verifies with is forwarded, so swapping Stripe for
 * one of the other five providers needs no change here.
 */
const SIGNATURE_HEADERS = [
    "creem-signature",
    "stripe-signature",
    "svix-id",
    "svix-signature",
    "svix-timestamp",
    "webhook-id",
    "webhook-signature",
    "webhook-timestamp",
];

// lunora-advisor-exempt http_action_missing_auth_guard -- the provider signs the body; processWebhook verifies it before any write
app.post(
    "/payment/webhook",
    httpAction(async (ctx, request) => {
        const headers: Record<string, string> = {};

        for (const name of SIGNATURE_HEADERS) {
            const value = request.headers.get(name);

            if (value !== null) {
                headers[name] = value;
            }
        }

        // Capped (413 past 1 MiB): the route is public and the body is read before its signature can be checked.
        const body = await readWebhookBody(request);

        const result = await ctx.runAction(internal.payment.processWebhook, { body, headers });

        return webhookResponse(result);
    }),
);

/**
 * The unsubscribe link of an alert mail. Public by design: the signature in the link is the authorisation, and it
 * names exactly one organisation, site and address (`lib/unsubscribe.ts`).
 */
// lunora-advisor-exempt http_action_missing_auth_guard -- the signed link is the authorisation; handleUnsubscribe verifies it first
const unsubscribe = httpAction(async (ctx, request) =>
    handleUnsubscribe(request, {
        // Anonymous callers are refused on every shard; the scheduler is not, so the removal is handed to it.
        remove: async (organizationId, siteId, email) => {
            await ctx.runMutation(internal.alerts.requestUnsubscribe, { email, organizationId, siteId });

            return true;
        },
        secret: String((env as Record<string, unknown>)["BETTER_AUTH_SECRET"] ?? ""),
    }),
);

app.get("/unsubscribe", unsubscribe);
app.post("/unsubscribe", unsubscribe);

/** The same for the monthly client report: its own signature purpose, and it removes the address from that list only. */
// lunora-advisor-exempt http_action_missing_auth_guard -- the signed link is the authorisation; handleUnsubscribe verifies it first
const unsubscribeReport = httpAction(async (ctx, request) =>
    handleUnsubscribe(request, {
        copy: REPORT_COPY,
        purpose: REPORT_PURPOSE,
        remove: async (organizationId, siteId, email) => {
            await ctx.runMutation(internal.monthly_report.requestUnsubscribe, { email, organizationId, siteId });

            return true;
        },
        secret: String((env as Record<string, unknown>)["BETTER_AUTH_SECRET"] ?? ""),
    }),
);

app.get("/unsubscribe/report", unsubscribeReport);
app.post("/unsubscribe/report", unsubscribeReport);

/** The same for the mail after a scheduled check: it switches the mail off for the site. */
// lunora-advisor-exempt http_action_missing_auth_guard -- the signed link is the authorisation; handleUnsubscribe verifies it first
const unsubscribeResult = httpAction(async (ctx, request) =>
    handleUnsubscribe(request, {
        copy: RESULT_COPY,
        purpose: RESULT_PURPOSE,
        remove: async (organizationId, siteId, email) => {
            await ctx.runMutation(internal.result_mails.requestSwitchOff, { email, organizationId, siteId });

            return true;
        },
        secret: String((env as Record<string, unknown>)["BETTER_AUTH_SECRET"] ?? ""),
    }),
);

app.get("/unsubscribe/result", unsubscribeResult);
app.post("/unsubscribe/result", unsubscribeResult);

/**
 * Data for the public shared-report page. The token is the whole authorisation: signature, expiry, and the run
 * must still exist and belong to the organisation the token names.
 */
app.get(
    "/shared-report/:token",
    httpAction(async (ctx, request) => {
        const secret = String((env as Record<string, unknown>)["BETTER_AUTH_SECRET"] ?? "");
        const gone = (): Response => Response.json({ error: "not_found" }, { headers: { "cache-control": "no-store" }, status: 404 });
        const claims = await readToken(secret, new URL(request.url).pathname.split("/").pop() ?? "", Date.now());

        if (claims === undefined) {
            return gone();
        }

        // The page sends the token as `x-share-token`; the request's identity is then the share pseudo user, which the
        // shard admits to this organisation only and `runs.sharedReport` limits to this run.
        const shared = (await ctx.forShard(claims.organizationId).runQuery(api.runs.sharedReport, {})) as { branding: Branding | null; report: string; siteName: string } | null;

        return shared ? Response.json(shared, { headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } }) : gone();
    }),
);

/**
 * A picture of the element a finding names (`lunora/lib/shots.ts`), for a signed-in member who may read runs (`runs.shotAccess` asks the action and
 * that the run is the caller's organisation's). The bucket is private and there is no other way to a picture; the answer is never cached.
 */
app.get(
    "/report-shots/:runId/:id",
    httpAction(async (ctx, request) => reportShot(ctx, request, async () => shotsBucketOf({}))),
);

/** The evidence package of a run (report, measures, redacted HARs, state screenshots, manifest) as a ZIP. */
app.get(
    "/report-evidence/:runId",
    httpAction(async (ctx, request) => reportEvidence(ctx, request, async () => shotsBucketOf({}))),
);

/**
 * A picture of a shared report: the token in the path is the whole authorisation, as for the report (`shareIdentity` reads it from this path, as an image
 * cannot send a header), and `runs.sharedShotAccess` limits it to the run the token names.
 */
app.get(
    "/shared-report/:token/shots/:id",
    httpAction(async (ctx, request) =>
        sharedShot(ctx, request, { bucketOf: async () => shotsBucketOf({}), now: Date.now(), secret: String((env as Record<string, unknown>)["BETTER_AUTH_SECRET"] ?? "") }),
    ),
);

/**
 * The free one-off check for anyone: no account. Bot check, per-visitor and global counters and the kill switch run before the engine does any
 * work (`lib/public-check.ts`). The visitor's address is `cf-connecting-ip`, which Cloudflare sets and a client cannot forge. The report is
 * stored as a snapshot for seven days behind a random link, which the answer carries, and the same page within six hours is answered from it
 * (`lunora/public-checks.ts`). Nothing of the visitor is stored with it.
 */
// lunora-advisor-exempt http_action_missing_auth_guard -- public by design: Turnstile, per-visitor and global counters run first
app.post(
    "/api/check",
    httpAction(async (ctx, request) => {
        const body = (await request.json().catch(() => ({}))) as { address?: unknown; from?: unknown; locale?: unknown; token?: unknown };
        const ip = request.headers.get("cf-connecting-ip") ?? undefined;
        const { fetch: engineFetch, secret: engineSecret, url: engineUrl } = await readEngineLink({ fetch: ctx.fetch }, "free");
        const result = await publicCheck(
            { address: typeof body.address === "string" ? body.address.slice(0, 2048) : "", from: checkOriginOf(body.from), ip, locale: publicCheckLocale(body.locale), token: typeof body.token === "string" ? body.token : undefined },
            {
                allow: async (key, limit, windowMs) => ((await ctx.runMutation(internal.abuse.take, { key, limit, windowMs })) as { allowed: boolean }).allowed,
                blocked: blockedOf((args) => ctx.runQuery(internal.public_checks.blocked, args) as Promise<boolean>),
                check: (origin, locale) => callHttpEngine(engineFetch, engineUrl, { budget: planById("free").limits.pagesPerCheck, locale, origin, pinned: [], respectRobots: true, rotation: [] }, engineSecret),
                count: async (metric) => countSafely(consoleLog, metric, () => ctx.runMutation(internal.metrics.increment, { at: Date.now(), metric }), COUNT_WAIT_MS),
                hashVisitor: (visitor) => hashVisitor(String((env as Record<string, unknown>)["BETTER_AUTH_SECRET"] ?? ""), visitor),
                killed: (await readEnv({}, "KILL_SWITCH")) === "1",
                log: logFailure,
                monthKey: new Date().toISOString().slice(0, 7),
                reuse: reuseOf((args) => ctx.runQuery(internal.public_checks.find, args) as Promise<{ createdAt: number; expiresAt: number; json: string; token: string } | null>, logFailure),
                save: saveOf(
                    String((env as Record<string, unknown>)["BETTER_AUTH_SECRET"] ?? ""),
                    (args) => ctx.runMutation(internal.public_checks.save, args) as Promise<{ created: boolean; createdAt: number; expiresAt: number; json: string; token: string }>,
                    logFailure,
                ),
                verifyBot: async (token, address) => verifyTurnstile(ctx.fetch, { hostname: hostnameOf(await readEnv({}, "BETTER_AUTH_URL")), secret: await readEnv({}, "TURNSTILE_SECRET") }, token, address),
                warm: () => warmEngineLink({ fetch: engineFetch, secret: engineSecret, url: engineUrl }),
            },
        );

        return result.ok
            ? Response.json({ checkedAt: result.checkedAt, expiresAt: result.expiresAt ?? null, origin: result.origin, report: result.report, reused: result.reused, token: result.token ?? null }, { headers: { "cache-control": "no-store" } })
            : Response.json({ code: result.code }, { headers: { "cache-control": "no-store" }, status: result.status });
    }),
);

/**
 * The stored result a link names, for its page (`/check/<token>`). The token is the whole authorisation; an unknown, a malformed and an expired
 * one are the same 404. Never cached and never indexed.
 */
// lunora-advisor-exempt http_action_missing_auth_guard -- public by design: a signed 128-bit random token is the authorisation, as for a shared report; it is verified before the store is asked
app.get(
    "/api/check/:token",
    httpAction(async (ctx, request) => {
        const token = new URL(request.url).pathname.split("/").pop() ?? "";
        const gone = (): Response => Response.json({ error: "not_found" }, { headers: { "cache-control": "no-store", "x-robots-tag": "noindex" }, status: 404 });
        const found = await readSnapshot(String((env as Record<string, unknown>)["BETTER_AUTH_SECRET"] ?? ""), token, (value) => ctx.runQuery(internal.public_checks.read, { token: value }) as Promise<{ createdAt: number; expiresAt: number; json: string; locale: "de" | "en"; origin: string; token: string } | null>);

        return found ? Response.json(found, { headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } }) : gone();
    }),
);

/*
 * The MCP server (plan 012): `lunora/mcp/identity.ts` turns an MCP access token or a personal token on this route into an
 * identity; without one the answer is 401 with the pointer to the discovery document, so a client starts its OAuth flow.
 * The tools (`lunora/mcp/tools.ts`) call public functions under that identity, so `requireAction` decides every call.
 */
const mcpRoute = httpAction(async (ctx, request) => mcpRequest(ctx, request, env as unknown as McpAuthEnv));

app.post(MCP_PATH, mcpRoute);
app.get(MCP_PATH, mcpRoute);
app.delete(MCP_PATH, mcpRoute);

/*
 * The discovery documents of the public pages about the server (plan 039). Both answer 404 while the server is off (`MCP_ENABLED=0`, or no `BETTER_AUTH_URL`), like `/mcp`:
 * the server card (a draft of the MCP extension) at the address the draft reserves, and the API catalog of RFC 9727.
 */
app.get(SERVER_CARD_PATH, httpAction(async (_ctx, request) => serverCardResponse(env as unknown as McpAuthEnv, request)));
app.options(SERVER_CARD_PATH, httpAction(async (_ctx, request) => serverCardResponse(env as unknown as McpAuthEnv, request)));
app.get(API_CATALOG_PATH, httpAction(async (_ctx, request) => apiCatalogResponse(env as unknown as McpAuthEnv, request)));

// The domain proof for a directory of assistants: a token the directory gave out, public by design.
app.get(DOMAIN_PROOF_PATH, httpAction(async () => domainProofResponse(await readEnv({}, "OPENAI_APPS_CHALLENGE"))));

/*
 * The HTTP API (`lunora/api/routes.ts`): an organisation's API key on `/api/v1`. The key is turned into an identity before a handler
 * runs (`lunora/api/identity.ts`), and each route calls the same public functions as the web app, so `requireAction` decides; a
 * request without a valid key is answered 401 in the API's own error shape. The routes are the ones of `API_ROUTES` (`lib/permissions.ts`).
 * The OpenAPI document is public: it says what the routes are, nothing about any organisation.
 */
app.get("/api/v1/sites", httpAction(async (ctx) => listSites(ctx)));
app.post("/api/v1/sites/:id/runs", httpAction(async (ctx, request) => startRun(ctx, request)));
app.get("/api/v1/runs/:id", httpAction(async (ctx, request) => getRun(ctx, request)));
app.get("/api/v1/runs/:id/findings", httpAction(async (ctx, request) => getFindings(ctx, request)));
app.get("/api/v1/openapi.json", httpAction(async () => Response.json(openApiDocument(), { headers: { "cache-control": "public, max-age=300" } })));
// Any other path under /api/v1 is the API's own 404, not the app's page.
app.all("/api/v1/*", httpAction(async () => notFound()));

/*
 * The dev payment provider's checkout and portal pages (`lunora/payment/dev-provider.ts`). Development only: a production build
 * replaces `import.meta.env.DEV` with false and drops the routes, and the handler answers 404 unless `.dev.vars` asks for the
 * provider. Each button posts a signed event through the same `processWebhook` the provider webhook above uses.
 */
if (import.meta.env.DEV) {
    // lunora-advisor-exempt http_action_missing_auth_guard -- development only; the checkout id is random and the portal link is signed
    const devPayments = httpAction(async (ctx, request) => {
        const { handleDevPaymentRequest } = await import("./payment/dev-provider");

        return handleDevPaymentRequest(request, env as unknown as DevPaymentEnv, async (event) => ctx.runAction(internal.payment.processWebhook, event));
    });

    app.all("/dev/checkout/*", devPayments);
    app.all("/dev/portal/*", devPayments);
}

/*
 * Everything else is the app itself: the TanStack Start SSR handler, so one worker serves both planes. It stays the last route,
 * so the routes above are matched first. `/_lunora/*` and `/api/auth/*` never reach this router: the runtime dispatches them
 * ahead of it. Declared here, in the module that owns the router, so a hot reload builds a fresh router with it instead of
 * adding a route to one that has already served requests.
 */
app.all("*", async (c) => ssr.fetch(c.req.raw));

export default app;
