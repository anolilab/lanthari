/**
 * Cloudflare Queues. One queue: mails to send after a run, an alert or, on a plan without alerts, the result of a scheduled check.
 *
 * The consumer is trusted server code (its `run` calls skip end-user RLS), so it only forwards ids to
 * `alerts.deliver` or `result_mails.deliver`, which read the site and its recipients themselves.
 */
import { defineQueue } from "@lunora/queue";

import { internal } from "#lunora/_generated/internal.js";
import { logFailure } from "./lib/failure.js";

export interface AlertMessage {
    kind: "failed" | "findings" | "result";
    organizationId: string;
    runId: string;
    siteId: string;
}

export const alertQueue = defineQueue<AlertMessage>({
    handler: async (_ctx, batch) => {
        for (const message of batch.messages) {
            const { kind, organizationId, runId, siteId } = message.body;

            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- each message is acknowledged only after its own delivery, in order
            await (kind === "result"
                ? message.run(internal.result_mails.deliver, { organizationId, runId, siteId }, { shardKey: organizationId })
                : message.run(internal.alerts.deliver, { kind, organizationId, runId, siteId }, { shardKey: organizationId }));
            message.ack();
        }
    },
    deadLetterQueue: "alert-queue-dlq",
    maxRetries: 3,
});

/**
 * Alerts that failed every delivery attempt. The mail is not retried from here: by now the run is old news, and a resend
 * would arrive late and out of order. Each one is logged with its ids, so a failed alert can be found in the Worker logs
 * and the run looked at, then acknowledged so the queue does not hold it until retention drops it unseen.
 */
export const alertQueueDlq = defineQueue<AlertMessage>({
    handler: (_ctx, batch) => {
        for (const message of batch.messages) {
            logFailure("alert.undelivered", { ...message.body });
            message.ack();
        }
    },
});
