/**
 * Routes the payment library's observer events to the operator log: failures and drift at error level, routine events as
 * structured info. The event shape and its type list stay owned here rather than in the Worker wiring.
 */
import type { PaymentObserver } from "@lunora/payment";

import { logFailure } from "../lib/failure.js";

type PaymentEvent = Parameters<PaymentObserver>[0];

const PAYMENT_FAILURE_EVENTS: ReadonlySet<PaymentEvent["type"]> = new Set(["reconcile.error", "reconcile.drift", "payment.failed", "subscription.past_due", "usage.report_failed"]);

export const observePaymentEvent: PaymentObserver = (event) => {
    const fields = {
        provider: event.provider,
        type: event.type,
        ...("referenceId" in event && typeof event.referenceId === "string" ? { referenceId: event.referenceId } : {}),
    };

    if (PAYMENT_FAILURE_EVENTS.has(event.type)) {
        logFailure("payment.provider_event", fields);
    } else {
        // eslint-disable-next-line no-console -- routine provider events are information, not failures
        console.log(JSON.stringify({ event: "payment.event", ...fields }));
    }
};
