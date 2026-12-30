/**
 * A payment provider for local development: checkout, the billing portal and the provider's events, without a provider
 * account. Plans, seats, invitations, upgrades, downgrades and the failed-payment mail can then be used and tested offline.
 *
 * - `createDevPaymentAdapter` implements `PaymentAdapter`. It identifies as `creem`, because `ProviderId` is a closed list
 *   (anolilab/lunora#1833); the rows it writes stay in the local database.
 * - Its provider-side state (open checkouts, subscriptions) lives in two `dev_payment_*` tables in the local D1.
 * - `handleDevPaymentRequest` serves `/dev/checkout/<id>` and `/dev/portal/<customer>`. Every button there turns into a signed
 *   event that goes through the real webhook path (`processWebhook` → `handleWebhook` → `parseWebhook`), like a provider's.
 *
 * Fail closed: it builds and answers only when `WORKER_ENV` is exactly `development` and `PAYMENT_PROVIDER` is `dev`, with a
 * `DEV_PAYMENT_SECRET` of its own (never the real webhook secret). The callers also put it behind `import.meta.env.DEV`, so a
 * production build does not contain it.
 */
import type { D1DatabaseLike } from "@lunora/d1";
import type { PaymentAdapter, Subscription, SubscriptionState, WebhookAction, WebhookActionType } from "@lunora/payment";
import { constantTimeEqual, hmacSha256Hex, LunoraPaymentError } from "@lunora/payment";

import { GRACE_MS } from "../lib/billing.js";
import { PLANS } from "../plans.js";

const PROVIDER = "creem";
const DAY_MS = 86_400_000;
/** The grace period after a failed payment, and a minute more. */
const PAST_GRACE_MS = GRACE_MS + 60_000;
const PERIOD_MS = 30 * DAY_MS;
const SIGNATURE_HEADER = "webhook-signature";
const MIN_SECRET_LENGTH = 32;

export interface DevPaymentEnv {
    APP_BASE_URL?: unknown;
    DB?: unknown;
    DEV_PAYMENT_SECRET?: unknown;
    PAYMENT_PROVIDER?: unknown;
    WORKER_ENV?: unknown;
}

interface DevPaymentConfig {
    baseUrl: string;
    db: D1DatabaseLike;
    secret: string;
}

/** True only on a development worker that asked for the dev provider. Anything unset or different is false. */
export const isDevPayments = (env: DevPaymentEnv): boolean => env.WORKER_ENV === "development" && env.PAYMENT_PROVIDER === "dev";

/** The configuration, or an error that says what is missing. Refuses everything outside development. */
const configFrom = (env: DevPaymentEnv): DevPaymentConfig => {
    if (!isDevPayments(env)) {
        throw new LunoraPaymentError("CONFIG_INVALID", "the dev payment provider runs only with WORKER_ENV=development and PAYMENT_PROVIDER=dev");
    }

    if (typeof env.DEV_PAYMENT_SECRET !== "string" || env.DEV_PAYMENT_SECRET.length < MIN_SECRET_LENGTH) {
        throw new LunoraPaymentError("CONFIG_INVALID", "the dev payment provider needs DEV_PAYMENT_SECRET (32+ characters); run `pnpm service:setup`");
    }

    if (typeof env.APP_BASE_URL !== "string" || !URL.canParse(env.APP_BASE_URL)) {
        throw new LunoraPaymentError("CONFIG_INVALID", "the dev payment provider needs APP_BASE_URL");
    }

    if (typeof env.DB !== "object" || env.DB === null) {
        throw new LunoraPaymentError("CONFIG_INVALID", "the dev payment provider needs the DB binding");
    }

    return { baseUrl: new URL(env.APP_BASE_URL).origin, db: env.DB as D1DatabaseLike, secret: env.DEV_PAYMENT_SECRET };
};

/* ---------- Provider-side state ---------- */

interface SubscriptionRow {
    cancel_at_period_end: number;
    created_at: number;
    customer_id: string;
    id: string;
    period_end: number;
    period_start: number;
    price_id: string;
    reference_id: string;
    state: SubscriptionState;
    updated_at: number;
}

interface CheckoutRow {
    cancel_url: string | null;
    customer_id: string | null;
    id: string;
    idempotency_key: string | null;
    price_id: string;
    reference_id: string;
    state: "canceled" | "open" | "paid";
    success_url: string;
}

const SCHEMA = [
    `CREATE TABLE IF NOT EXISTS dev_payment_checkouts (id TEXT PRIMARY KEY, idempotency_key TEXT, reference_id TEXT NOT NULL,
        customer_id TEXT, price_id TEXT NOT NULL, success_url TEXT NOT NULL, cancel_url TEXT, state TEXT NOT NULL, created_at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS dev_payment_subscriptions (id TEXT PRIMARY KEY, reference_id TEXT NOT NULL, customer_id TEXT NOT NULL,
        price_id TEXT NOT NULL, state TEXT NOT NULL, cancel_at_period_end INTEGER NOT NULL, period_start INTEGER NOT NULL,
        period_end INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
];

const ready = new WeakMap<D1DatabaseLike, Promise<void>>();

/** Creates the two tables once per database binding. */
const tables = async (db: D1DatabaseLike): Promise<D1DatabaseLike> => {
    let pending = ready.get(db);

    if (pending === undefined) {
        pending = (async () => {
            for (const statement of SCHEMA) {
                // react-doctor-disable-next-line react-doctor/async-await-in-loop -- the schema statements run in their listed order
                await db.prepare(statement).run();
            }
        })();
        ready.set(db, pending);
    }

    await pending;

    return db;
};

const toSubscription = (row: SubscriptionRow): Subscription => {
    return {
        cancelAtPeriodEnd: row.cancel_at_period_end === 1,
        createdAt: row.created_at,
        currentPeriodEnd: row.period_end,
        currentPeriodStart: row.period_start,
        id: row.id,
        priceId: row.price_id,
        provider: PROVIDER,
        quantity: 1,
        referenceId: row.reference_id,
        state: row.state,
        updatedAt: row.updated_at,
    };
};

const readSubscription = async (db: D1DatabaseLike, id: string): Promise<SubscriptionRow> => {
    const row = await (await tables(db)).prepare("SELECT * FROM dev_payment_subscriptions WHERE id = ?").bind(id).first<SubscriptionRow>();

    if (row === null) {
        throw new LunoraPaymentError("NOT_FOUND", `no dev subscription "${id}"`);
    }

    return row;
};

/** Writes the changed fields and returns the row as it now stands. */
const writeSubscription = async (db: D1DatabaseLike, row: SubscriptionRow, patch: Partial<SubscriptionRow>, now: number): Promise<SubscriptionRow> => {
    const next = { ...row, ...patch, updated_at: now };

    await db
        .prepare("UPDATE dev_payment_subscriptions SET price_id = ?, state = ?, cancel_at_period_end = ?, period_start = ?, period_end = ?, updated_at = ? WHERE id = ?")
        .bind(next.price_id, next.state, next.cancel_at_period_end, next.period_start, next.period_end, next.updated_at, next.id)
        .run();

    return next;
};

const unsupported = async (): Promise<never> => {
    throw new LunoraPaymentError("PROVIDER_ERROR", "the dev payment provider sells subscriptions only");
};

/* ---------- Events ---------- */

/** What an event says besides the subscription's state: that a period was paid, or that a payment was refunded. */
export interface DevEventExtra {
    paid?: true;
    refund?: { amountMinor: number };
}

interface DevEvent extends DevEventExtra {
    id: string;
    occurredAt: number;
    subscription: Subscription & { customerId: string };
    type: WebhookActionType;
}

/** The body and headers a provider would post to `/payment/webhook` for this change. */
export const signedEvent = async (secret: string, type: WebhookActionType, row: SubscriptionRow, now: number, extra: DevEventExtra = {}): Promise<{ body: string; headers: Record<string, string> }> => {
    const event: DevEvent = { ...extra, id: `dev_evt_${crypto.randomUUID()}`, occurredAt: now, subscription: { ...toSubscription(row), customerId: row.customer_id }, type };
    const body = JSON.stringify(event);

    return { body, headers: { "content-type": "application/json", [SIGNATURE_HEADER]: await hmacSha256Hex(secret, body) } };
};

const parseEvent = (payload: string): DevEvent => {
    try {
        return JSON.parse(payload) as DevEvent;
    } catch (error) {
        throw new LunoraPaymentError("WEBHOOK_SIGNATURE_INVALID", "the dev payment event is not JSON", { cause: error });
    }
};

/* ---------- The adapter ---------- */

export const createDevPaymentAdapter = (env: DevPaymentEnv, clock: () => number = Date.now): PaymentAdapter => {
    const { baseUrl, db, secret } = configFrom(env);

    const change = async (id: string, patch: Partial<SubscriptionRow>): Promise<Subscription> =>
        toSubscription(await writeSubscription(db, await readSubscription(db, id), patch, clock()));

    return {
        cancelPayment: unsupported,
        cancelSubscription: async (id, options) => change(id, options?.atPeriodEnd ? { cancel_at_period_end: 1 } : { state: "canceled" }),
        // "server": an event's organisation comes from the row `createCheckout` wrote here, never from something a buyer can fill in.
        capabilities: { checkoutExpiry: false, merchantOfRecord: true, portal: true, referenceSource: "server", usageMetering: false },
        capturePayment: unsupported,
        createCheckout: async (input) => {
            const store = await tables(db);
            const known =
                input.idempotencyKey === undefined
                    ? null
                    : await store.prepare("SELECT id FROM dev_payment_checkouts WHERE idempotency_key = ? AND state = 'open'").bind(input.idempotencyKey).first<{ id: string }>();
            const id = known?.id ?? `dev_chk_${crypto.randomUUID()}`;

            if (known === null) {
                await store
                    .prepare(
                        "INSERT INTO dev_payment_checkouts (id, idempotency_key, reference_id, customer_id, price_id, success_url, cancel_url, state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)",
                    )
                    .bind(id, input.idempotencyKey ?? null, input.referenceId, input.customerId ?? null, input.priceId, input.successUrl, input.cancelUrl ?? null, clock())
                    .run();
            }

            return { id, provider: PROVIDER, url: `${baseUrl}/dev/checkout/${id}` };
        },
        createPortalSession: async ({ customerId, returnUrl }) => {
            const query = new URLSearchParams({ return: returnUrl, sig: await portalSignature(secret, customerId) });

            return { url: `${baseUrl}/dev/portal/${encodeURIComponent(customerId)}?${query.toString()}` };
        },
        getOrCreateCustomer: async ({ email, referenceId }) => {
            return { createdAt: clock(), email, id: `dev_cus_${referenceId}`, provider: PROVIDER, referenceId };
        },
        getPaymentStatus: unsupported,
        getSubscriptionStatus: async (id) => toSubscription(await readSubscription(db, id)),
        identifier: PROVIDER,
        parseWebhook: async ({ headers, payload }): Promise<WebhookAction> => {
            const given = new Headers(headers as HeadersInit).get(SIGNATURE_HEADER) ?? "";

            if (!constantTimeEqual(given, await hmacSha256Hex(secret, payload))) {
                throw new LunoraPaymentError("WEBHOOK_SIGNATURE_INVALID", "the dev payment event is not signed with DEV_PAYMENT_SECRET");
            }

            const { id, occurredAt, subscription, type } = parseEvent(payload);

            return {
                cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
                currentPeriodEnd: subscription.currentPeriodEnd,
                currentPeriodStart: subscription.currentPeriodStart,
                customerId: subscription.customerId,
                eventId: id,
                occurredAt,
                priceId: subscription.priceId,
                provider: PROVIDER,
                quantity: subscription.quantity,
                referenceId: subscription.referenceId,
                subscriptionId: subscription.id,
                type,
            };
        },
        refundPayment: unsupported,
        resumeSubscription: async (id) => change(id, { cancel_at_period_end: 0 }),
        updateSubscription: async (id, patch) => change(id, patch.priceId === undefined ? {} : { price_id: patch.priceId }),
    };
};

/* ---------- The checkout and portal pages ---------- */

const portalSignature = async (secret: string, customerId: string): Promise<string> => hmacSha256Hex(secret, `portal:${customerId}`);

const escape = (text: string): string =>
    text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

const planName = (priceId: string): string => PLANS.find((plan) => plan.priceId === priceId)?.name ?? priceId;

const STATE_WORD: Record<SubscriptionState, string> = { active: "aktiv", canceled: "gekündigt", past_due: "Zahlung offen", paused: "pausiert", trialing: "Testphase" };

const page = (title: string, body: string): Response =>
    new Response(
        `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title>
<style>body{font:16px/1.5 Inter,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;color:#1b1714;background:#f4f4f4}
.note{padding:.75rem 1rem;border:1px dashed currentColor}section{margin:1.5rem 0;padding:1rem;background:#fff;border:1px solid #ebebeb}
form{display:inline}button{font:inherit;margin:.25rem .25rem 0 0;padding:.5rem 1rem;border:1px solid #1b1714;background:#fff;color:#1b1714;cursor:pointer}
button.primary{background:#1b1714;color:#fff}a{color:#1b1714}</style></head><body>
<p class="note">Entwicklungs-Zahlungsanbieter: nichts hier wird abgerechnet. Jede Schaltfläche schickt das Ereignis, das ein echter Anbieter senden würde.</p>
${body}</body></html>`,
        { headers: { "cache-control": "no-store", "content-type": "text/html; charset=utf-8" } },
    );

const button = (action: string, label: string, extra = "", primary = false): string =>
    `<form method="post"><input type="hidden" name="action" value="${escape(action)}">${extra}<button${primary ? ' class="primary"' : ""}>${escape(label)}</button></form>`;

const redirect = (to: string): Response => new Response(null, { headers: { location: to }, status: 303 });

const notFound = (): Response => new Response("Not found", { status: 404 });

/** A return address on this app, or the app's start page: never an address elsewhere. */
const sameOrigin = (baseUrl: string, candidate: string | null): string => (candidate !== null && URL.canParse(candidate) && new URL(candidate).origin === baseUrl ? candidate : baseUrl);

export type Emit = (event: { body: string; headers: Record<string, string> }) => Promise<unknown>;

const checkoutPage = async (request: Request, config: DevPaymentConfig, id: string, emit: Emit, now: number): Promise<Response> => {
    const store = await tables(config.db);
    const checkout = await store.prepare("SELECT * FROM dev_payment_checkouts WHERE id = ?").bind(id).first<CheckoutRow>();

    if (checkout === null) {
        return notFound();
    }

    if (request.method === "GET") {
        if (checkout.state !== "open") {
            return page("Checkout", `<h1>Dieser Checkout ist abgeschlossen.</h1><p><a href="${escape(sameOrigin(config.baseUrl, checkout.success_url))}">Zurück zur App</a></p>`);
        }

        return page(
            "Checkout",
            `<h1>Plan ${escape(planName(checkout.price_id))} abonnieren</h1><p>Organisation <code>${escape(checkout.reference_id)}</code></p>${button("pay", "Bezahlen", "", true)}${button("cancel", "Abbrechen")}`,
        );
    }

    const action = (await request.formData()).get("action");

    if (checkout.state !== "open") {
        return redirect(sameOrigin(config.baseUrl, checkout.success_url));
    }

    if (action === "pay") {
        const row: SubscriptionRow = {
            cancel_at_period_end: 0,
            created_at: now,
            customer_id: checkout.customer_id ?? `dev_cus_${checkout.reference_id}`,
            id: `dev_sub_${crypto.randomUUID()}`,
            period_end: now + PERIOD_MS,
            period_start: now,
            price_id: checkout.price_id,
            reference_id: checkout.reference_id,
            state: "active",
            updated_at: now,
        };

        await store
            .prepare(
                "INSERT INTO dev_payment_subscriptions (id, reference_id, customer_id, price_id, state, cancel_at_period_end, period_start, period_end, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(row.id, row.reference_id, row.customer_id, row.price_id, row.state, row.cancel_at_period_end, row.period_start, row.period_end, row.created_at, row.updated_at)
            .run();
        await store.prepare("UPDATE dev_payment_checkouts SET state = 'paid' WHERE id = ?").bind(id).run();
        await emit(await signedEvent(config.secret, "subscription.active", row, now, { paid: true }));

        return redirect(sameOrigin(config.baseUrl, checkout.success_url));
    }

    await store.prepare("UPDATE dev_payment_checkouts SET state = 'canceled' WHERE id = ?").bind(id).run();

    return redirect(sameOrigin(config.baseUrl, checkout.cancel_url));
};

/** What a portal button does to a subscription, and the event a provider would send for it. */
const PORTAL_ACTIONS: Record<string, (row: SubscriptionRow, now: number) => { extra?: DevEventExtra; patch: Partial<SubscriptionRow>; type: WebhookActionType } | undefined> = {
    "cancel-at-end": (row) => (row.state === "canceled" ? undefined : { patch: { cancel_at_period_end: 1 }, type: "subscription.updated" }),
    "cancel-now": (row) => (row.state === "canceled" ? undefined : { patch: { state: "canceled" }, type: "subscription.canceled" }),
    "payment-fails": (row) => (row.state === "canceled" ? undefined : { patch: { state: "past_due" }, type: "subscription.past_due" }),
    // The dev clock for billing: the period ended more than a week ago and is still unpaid, so the plan's grace is over.
    "grace-ends": (row, now) =>
        row.state === "canceled" ? undefined : { patch: { period_end: now - PAST_GRACE_MS, state: "past_due" }, type: "subscription.past_due" },
    renew: (row, now) =>
        row.state === "canceled"
            ? undefined
            : {
                  extra: { paid: true },
                  patch: { period_end: Math.max(row.period_end, now) + PERIOD_MS, period_start: Math.max(row.period_end, now), state: "active" },
                  type: row.state === "past_due" ? "subscription.active" : "subscription.updated",
              },
    // The last paid period is given back: the provider sends the refund, the subscription stays as it is.
    refund: (row) => (row.state === "canceled" ? undefined : { extra: { refund: { amountMinor: 0 } }, patch: {}, type: "subscription.updated" }),
    resume: (row) => (row.state === "canceled" ? undefined : { patch: { cancel_at_period_end: 0 }, type: "subscription.updated" }),
};

const portalPage = async (request: Request, config: DevPaymentConfig, customerId: string, emit: Emit, now: number): Promise<Response> => {
    const url = new URL(request.url);
    const form = request.method === "POST" ? await request.formData() : undefined;
    const sig = String(form?.get("sig") ?? url.searchParams.get("sig") ?? "");

    if (!constantTimeEqual(sig, await portalSignature(config.secret, customerId))) {
        return notFound();
    }

    const back = sameOrigin(config.baseUrl, String(form?.get("return") ?? url.searchParams.get("return") ?? ""));
    const store = await tables(config.db);

    if (form !== undefined) {
        const row = await store
            .prepare("SELECT * FROM dev_payment_subscriptions WHERE id = ? AND customer_id = ?")
            .bind(String(form.get("subscription") ?? ""), customerId)
            .first<SubscriptionRow>();
        const action = String(form.get("action") ?? "");
        const priceId = String(form.get("price") ?? "");
        const step =
            row === null
                ? undefined
                : action === "change-plan" && PLANS.some((plan) => plan.priceId === priceId)
                  ? { patch: { price_id: priceId }, type: "subscription.updated" as const }
                  : PORTAL_ACTIONS[action]?.(row, now);

        if (row !== null && step !== undefined) {
            const next = await writeSubscription(store, row, step.patch, now);

            await emit(await signedEvent(config.secret, step.type, next, now, step.extra));
        }

        return redirect(`${url.pathname}?${new URLSearchParams({ return: back, sig }).toString()}`);
    }

    const { results } = await store
        .prepare("SELECT * FROM dev_payment_subscriptions WHERE customer_id = ? ORDER BY created_at DESC")
        .bind(customerId)
        .all<SubscriptionRow>();
    const hidden = (id: string): string =>
        `<input type="hidden" name="subscription" value="${escape(id)}"><input type="hidden" name="sig" value="${escape(sig)}"><input type="hidden" name="return" value="${escape(back)}">`;
    const sections = results.map((row) => {
        const other = PLANS.filter((plan) => plan.priceId !== undefined && plan.priceId !== row.price_id);
        const controls =
            row.state === "canceled"
                ? ""
                : [
                      button("renew", "Verlängern", hidden(row.id)),
                      button("refund", "Letzte Zahlung erstatten", hidden(row.id)),
                      button("payment-fails", "Zahlung schlägt fehl", hidden(row.id)),
                      button("grace-ends", "Gnadenfrist abgelaufen", hidden(row.id)),
                      row.cancel_at_period_end === 1 ? button("resume", "Kündigung zurücknehmen", hidden(row.id)) : button("cancel-at-end", "Zum Periodenende kündigen", hidden(row.id)),
                      button("cancel-now", "Sofort kündigen", hidden(row.id)),
                      ...other.map((plan) => button("change-plan", `Wechseln zu ${plan.name}`, `${hidden(row.id)}<input type="hidden" name="price" value="${escape(plan.priceId ?? "")}">`)),
                  ].join("");

        return `<section><h2>Plan ${escape(planName(row.price_id))}: ${escape(STATE_WORD[row.state])}${row.cancel_at_period_end === 1 ? ", endet zum Periodenende" : ""}</h2>
<p>Periode bis ${escape(new Date(row.period_end).toISOString().slice(0, 10))}</p>${controls}</section>`;
    });

    return page(
        "Abrechnungsportal",
        `<h1>Abrechnungsportal</h1>${sections.length === 0 ? "<p>Keine Abonnements.</p>" : sections.join("")}<p><a href="${escape(back)}">Zurück zur App</a></p>`,
    );
};

/**
 * Serves `/dev/checkout/<id>` and `/dev/portal/<customer>`. Answers 404 outside development, for an unknown checkout and for a
 * portal link without its signature. `emit` hands a signed event to the webhook path.
 */
export const handleDevPaymentRequest = async (request: Request, env: DevPaymentEnv, emit: Emit, now: number = Date.now()): Promise<Response> => {
    if (!isDevPayments(env) || (request.method !== "GET" && request.method !== "POST")) {
        return notFound();
    }

    const config = configFrom(env);
    const [, , kind, id] = new URL(request.url).pathname.split("/");

    if (id === undefined || id === "") {
        return notFound();
    }

    if (kind === "checkout") {
        return checkoutPage(request, config, decodeURIComponent(id), emit, now);
    }

    return kind === "portal" ? portalPage(request, config, decodeURIComponent(id), emit, now) : notFound();
};
