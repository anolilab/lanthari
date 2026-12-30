/**
 * What the commission ledger reads from a provider's webhook body: that a period was paid, or a payment refunded or charged back. The body is
 * only parsed after the payment package verified its signature (`payment:processWebhook`); the field names are the ones the
 * provider adapters read themselves. Pure, so the rules around it are testable without a Worker.
 *
 * It never says which organisation paid: the body's `metadata.referenceId` can be filled in by a buyer through a product link of the provider.
 * The caller takes the organisation from the payment package, which keeps it only for a checkout this app started.
 */

export interface PaymentFact {
    /** When the provider says it happened; the receipt time stands in when it says nothing. */
    at: number;
    /** The address the payer gave the provider, when the event carries the customer: the self-referral check compares it. */
    customerEmail?: string;
    eventId: string;
    kind: "paid" | "refund" | "chargeback";
    /** What a refund gives back, gross and in minor units: how much of the payment it is. Only on a refund. */
    refundMinor?: number;
    /** What the refunded payment cost the customer, gross and in minor units. Only on a refund. */
    paidMinor?: number;
    /** The provider's order of the payment, when the event names it: a refund or chargeback is matched to its period on it. */
    orderId?: string;
    /** The provider's transaction of the payment: the strongest name of a period, and what a refund names. */
    transactionId?: string;
    /** The provider's price or product id of the subscription, when the event names it. */
    priceId?: string;
    /** Start of the paid billing period: with the subscription it names the period. */
    periodStart?: number;
    subscriptionId?: string;
}

type Json = Record<string, unknown>;

const object = (value: unknown): Json => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {});
const text = (source: Json, ...keys: string[]): string | undefined => {
    for (const key of keys) {
        if (typeof source[key] === "string" && source[key] !== "") {
            return source[key];
        }
    }

    return undefined;
};
const time = (source: Json, ...keys: string[]): number | undefined => {
    for (const key of keys) {
        const value = source[key];
        const parsed = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : Number.NaN;

        if (Number.isFinite(parsed)) {
            return parsed;
        }
    }

    return undefined;
};
/** An id the provider gives either as a string or as an object with an `id`. */
const idOf = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : text(object(value), "id"));

/** A whole number of minor units the provider sent, or undefined. */
const minor = (source: Json, key: string): number | undefined => {
    const value = source[key];

    return typeof value === "number" && Number.isInteger(value) ? value : undefined;
};

/**
 * What a refund gives back and what the refunded payment cost, both gross, when they are in one currency: `refund_amount` over
 * `amount_paid` of the transaction (else of the order). Different currencies give no ratio. https://docs.creem.io/code/webhooks, section "refund.created".
 */
const refundAmounts = (payload: Json, transaction: Json): { paidMinor?: number; refundMinor?: number } => {
    const order = object(payload.order);
    const payment = minor(transaction, "amount_paid") === undefined ? order : transaction;
    const refundCurrency = text(payload, "refund_currency");
    const paidCurrency = text(payment, "currency");

    return refundCurrency !== undefined && paidCurrency !== undefined && refundCurrency.toUpperCase() !== paidCurrency.toUpperCase()
        ? {}
        : { paidMinor: minor(payment, "amount_paid"), refundMinor: minor(payload, "refund_amount") };
};

const parse = (body: string): Json | undefined => {
    try {
        return object(JSON.parse(body));
    } catch {
        return undefined;
    }
};

const creem = (event: Json, receivedAt: number): PaymentFact | undefined => {
    const eventId = text(event, "id", "event_id", "eventId");
    const type = text(event, "eventType", "type");
    const payload = object(event.object);
    const at = time(event, "created_at", "createdAt") ?? receivedAt;
    const subscription = object(payload.subscription);

    if (eventId === undefined) {
        return undefined;
    }

    if (type === "checkout.completed") {
        const order = object(payload.order);

        return {
            at,
            customerEmail: text(object(payload.customer), "email"),
            eventId,
            kind: "paid",
            orderId: idOf(payload.order),
            periodStart: time(subscription, "current_period_start_date", "currentPeriodStartDate"),
            priceId: idOf(payload.product) ?? idOf(subscription.product),
            subscriptionId: idOf(payload.subscription),
            transactionId: idOf(order.transaction) ?? text(subscription, "last_transaction_id", "lastTransactionId") ?? idOf(subscription.last_transaction),
        };
    }

    if (type === "subscription.paid") {
        const last = object(payload.last_transaction ?? payload.lastTransaction);

        return {
            at,
            customerEmail: text(object(payload.customer), "email"),
            eventId,
            kind: "paid",
            orderId: idOf(last.order),
            periodStart: time(payload, "current_period_start_date", "currentPeriodStartDate"),
            priceId: idOf(payload.product),
            subscriptionId: text(payload, "id"),
            transactionId: text(payload, "last_transaction_id", "lastTransactionId") ?? text(last, "id"),
        };
    }

    // A refund and a dispute both name the payment they undo: its transaction, its order, its subscription.
    if ((type === "refund.created" && text(payload, "status") === "succeeded") || type === "dispute.created") {
        const transaction = object(payload.transaction);
        const isRefund = type === "refund.created";

        return {
            at,
            eventId,
            kind: type === "dispute.created" ? "chargeback" : "refund",
            // A refund is shared out by its gross amount over the payment's (`refundAmounts`); a dispute takes the whole period back and reads none.
            ...(isRefund && refundAmounts(payload, transaction)),
            orderId: idOf(payload.order) ?? idOf(transaction.order),
            subscriptionId: idOf(payload.subscription) ?? idOf(transaction.subscription),
            transactionId: idOf(payload.transaction),
        };
    }

    return undefined;
};

/** The dev provider's events (`lunora/payment/dev-provider.ts`): it marks a paid period and a refund itself, as a real one does. */
const dev = (event: Json, receivedAt: number): PaymentFact | undefined => {
    const eventId = text(event, "id");
    const subscription = object(event.subscription);

    if (eventId === undefined) {
        return undefined;
    }

    const base = { at: time(event, "occurredAt") ?? receivedAt, eventId, subscriptionId: text(subscription, "id") };

    if (event.paid === true) {
        return { ...base, kind: "paid", periodStart: time(subscription, "currentPeriodStart"), priceId: text(subscription, "priceId") };
    }

    return event.refund === undefined ? undefined : { ...base, kind: "refund" };
};

/** The payment fact in a verified webhook body of `provider`, or undefined when the event is neither a paid period, a refund nor a chargeback. */
export const paymentFact = (provider: "creem" | "dev", body: string, receivedAt: number): PaymentFact | undefined => {
    const event = parse(body);

    if (event === undefined) {
        return undefined;
    }

    return provider === "creem" ? creem(event, receivedAt) : dev(event, receivedAt);
};
