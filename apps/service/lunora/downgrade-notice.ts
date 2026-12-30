/**
 * Mails the owners and admins when an organisation's plan has fallen to a smaller one (`lib/downgrade-notice.ts`). `lib/enforce.ts` schedules it on the
 * root shard in the transaction that applies the change, with the facts of that change; the claim lives in `billing_notices`, which is root-scoped.
 * A failed send is logged and left to the scheduler's retry: the claim is given back, so nothing is mailed twice.
 */
import { internal } from "#lunora/_generated/internal.js";
import { internalAction, v } from "#lunora/_generated/server.js";

import { notifyDowngrade } from "./lib/downgrade-notice.js";
import { appBaseUrl } from "./lib/env.js";
import { failureLoggerOf } from "./lib/failure.js";
import { ownersAndAdmins } from "./lib/org-emails.js";

export const notify = internalAction
    .input({ changedAt: v.number(), from: v.string(), loginsErased: v.number(), organizationId: v.string(), paused: v.number(), to: v.string() })
    .action(async ({ args: { organizationId, ...facts }, ctx }): Promise<{ sent: number }> => {
        const { sent } = await notifyDowngrade(
            {
                appUrl: await appBaseUrl(ctx),
                claim: (key) => ctx.runMutation(internal.billing_notices.claim, { key }),
                log: failureLoggerOf(ctx.log),
                recipients: ownersAndAdmins,
                release: async (key) => {
                    await ctx.runMutation(internal.billing_notices.release, { key });
                },
                send: async (mail) => {
                    await ctx.runAction(internal.mail.sendEmail, mail);
                },
            },
            organizationId,
            facts,
        );

        if (sent > 0) {
            ctx.log.info("billing.downgrade_mailed", { organizationId, sent });
        }

        return { sent };
    });
