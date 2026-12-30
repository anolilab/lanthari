/**
 * The places an organisation's alerts go besides the mail: a signed webhook, Slack, Teams, Discord, Telegram, Google Chat.
 *
 * A channel is one destination. Its address (for Telegram the bot token and the chat id) and a webhook's signing secret are
 * sealed (`lib/secret-box.ts`) and come back to nobody: the screen gets the host and the last characters. The webhook's secret is
 * shown once, when the channel is made. Owners and admins manage channels (`alerts.manage`); the plan must include alerts.
 *
 * Sending is in `lib/channel-send.ts`; `deliverToChannels` is what `alerts.deliver` calls after the mail, and the "Test senden"
 * button calls the same send. A failing channel never stops the mail or another channel.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { ActionCtx, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";
import { action, v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { advanceBreaker } from "./lib/channel-breaker.js";
import type { AlertMessage } from "./lib/channel-payload.js";
import { sendToChannel } from "./lib/channel-send.js";
import type { ChannelTarget, SendDeps } from "./lib/channel-send.js";
import { checkChannelUrl, isTelegramChat, isTelegramToken } from "./lib/channel-url.js";
import { errorCodeOf } from "./lib/failure.js";
import type { ChannelKind } from "./lib/channel-url.js";
import { resolveAddresses } from "./lib/doh.js";
import { callEngineDeliver } from "./lib/engine.js";
import { readEngineLink } from "./lib/engine-link.js";
import { readEnv } from "./lib/env.js";
import { channelOffMail } from "./lib/alert-mail.js";
import { appBaseUrl } from "./lib/env.js";
import { orgPlan } from "./lib/org-plan.js";
import { ownersAndAdmins } from "./lib/org-emails.js";
import { isPublicAddress } from "./lib/public-address.js";
import { currentKeyId, isSecretBoxAvailable, keyedHash, open, SECRET_BOX_UNAVAILABLE, SECRET_UNREADABLE, seal } from "./lib/secret-box.js";
import { newWebhookSecret } from "./lib/webhook-sign.js";
import { actionRateLimiter, byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";
import { planLimitError } from "./lib/refusal.js";
import { rlsInternalMutation, rlsInternalQuery, rlsMutation, rlsQuery } from "./policies/index.js";

/** How many channels an organisation may have: each chat send costs about three subrequests, and an alert sends to all of them. */
export const MAX_CHANNELS = 20;
const SEAL_KIND = "alert-channel";
const DESTINATION_PURPOSE = "alert-channel-destination";

const kindValue = v.union(v.literal("discord"), v.literal("googlechat"), v.literal("slack"), v.literal("teams"), v.literal("telegram"), v.literal("webhook"));

const actionLimits = { channels: { kind: "token bucket", period: 60_000, rate: 20 } } as const;
const channelLimit = rateLimit((ctx: ActionCtx) => actionRateLimiter(ctx, actionLimits), "channels", { key: byCaller });
const writeLimiter = dbLimiter(actionLimits);

/** What the screen may know about a channel. Never the address, the token or the secret. */
export interface ChannelRow {
    createdAt: number;
    enabled: boolean;
    failures: number;
    host: string;
    hint: string;
    id: string;
    kind: ChannelKind;
    lastAt: number | null;
    /** Written out, not `Receipt`: the generated client types copy the text of a return type. */
    lastStatus: "gone" | "ok" | "rejected" | "unavailable" | null;
    /** The site it is for; `null` is every site. */
    siteId: string | null;
}

const toRow = (row: { _creationTime?: number; _id: unknown; createdAt: number; disabledAt?: number | null | undefined; failures: number; host: string; hint: string; kind: ChannelKind; lastAt?: number | undefined; lastStatus?: "gone" | "ok" | "rejected" | "unavailable" | undefined; siteId: unknown }): ChannelRow => ({
    createdAt: row.createdAt,
    enabled: row.disabledAt === undefined || row.disabledAt === null,
    failures: row.failures,
    hint: row.hint,
    host: row.host,
    id: String(row._id),
    kind: row.kind,
    lastAt: row.lastAt ?? null,
    lastStatus: row.lastStatus ?? null,
    siteId: row.siteId === null ? null : String(row.siteId),
});

export const list = rlsQuery.query(async ({ ctx }): Promise<{ allowed: boolean; channels: ChannelRow[]; max: number }> => {
    const { organizationId } = await requireAction(ctx, "alerts.manage");
    const [{ plan }, rows] = await Promise.all([
        orgPlan(ctx, organizationId),
        ctx.db
            .query("alert_channels")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(MAX_CHANNELS + 1),
    ]);

    return { allowed: plan.limits.alerts, channels: rows.map((row) => toRow(row)), max: MAX_CHANNELS };
});

/** The reasons `add` can refuse, read before any work. */
export const addCheck = rlsInternalQuery.input({ organizationId: v.string(), siteId: v.union(v.id("sites"), v.null()) }).query(async ({ args: { organizationId, siteId }, ctx }): Promise<{ allowed: boolean; count: number; siteOk: boolean }> => {
    const [{ plan }, rows, site] = await Promise.all([
        orgPlan(ctx, organizationId),
        ctx.db
            .query("alert_channels")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(MAX_CHANNELS + 1),
        siteId === null ? null : ctx.db.get("sites", siteId),
    ]);

    return { allowed: plan.limits.alerts, count: rows.length, siteOk: siteId === null || (site !== null && site.organizationId === organizationId) };
});

/** What one destination is, as the text its hash is made of: the address, or for Telegram the token and the chat. */
const destinationText = (kind: ChannelKind, stored: Stored): string => `${kind}\n${kind === "telegram" ? `${stored.token ?? ""}\n${stored.chatId ?? ""}` : (stored.url ?? "")}`;

interface Stored {
    chatId?: string;
    secret?: string;
    token?: string;
    url?: string;
}

const refuse = (problem: string): LunoraError => new LunoraError("VALIDATION_ERROR", `channel: ${problem}`);

export const insert = rlsInternalMutation
    .input({
        createdBy: v.string(),
        destination: v.string(),
        host: v.string(),
        hint: v.string(),
        kind: kindValue,
        organizationId: v.string(),
        ref: v.string(),
        sealed: v.string().max(4000),
        siteId: v.union(v.id("sites"), v.null()),
    })
    .mutation(async ({ args, ctx }): Promise<string> => {
        if (ctx.shardKey !== args.organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        // Counted here, in the transaction that inserts: `addCheck` counts too, but two adds that both passed it would both get in.
        const held = await ctx.db
            .query("alert_channels")
            .withIndex("byOrg", (q) => q.eq("organizationId", args.organizationId))
            .take(MAX_CHANNELS);

        if (held.length >= MAX_CHANNELS) {
            throw planLimitError(`an organization may have ${MAX_CHANNELS} channels`);
        }

        const same = await ctx.db
            .query("alert_channels")
            .withIndex("byOrgDestination", (q) => q.eq("organizationId", args.organizationId).eq("destination", args.destination))
            .first();

        if (same) {
            throw new LunoraError("CONFLICT", "this destination is already a channel");
        }

        const id = await ctx.db.insert("alert_channels", { ...args, createdAt: ctx.now, failures: 0 });

        await recordActivity(ctx, { action: "alert.channel_added", actorId: args.createdBy, meta: { kind: args.kind }, organizationId: args.organizationId, subjectId: String(id), subjectType: "alert-channel" });
        ctx.log.info("alert.channel_added", { kind: args.kind, organizationId: args.organizationId });

        return String(id);
    });

/**
 * Adds a channel. The address is checked here, when it is saved, and again before each send: https only, the default port, no IP
 * literal; for a chat provider its own hosts; and every address the host resolves to must be public. A webhook's secret is made
 * here and returned once.
 */
export const add = action
    .input({
        chatId: v.optional(v.string().max(64)),
        kind: kindValue,
        siteId: v.union(v.id("sites"), v.null()),
        token: v.optional(v.string().max(200)),
        url: v.optional(v.string().max(2048)),
    })
    .use(channelLimit)
    .action(async ({ args, ctx }): Promise<{ id: string; secret?: string }> => {
        const { organizationId, userId } = await requireAction(ctx, "alerts.manage");
        const state = await ctx.runQuery(internal.alert_channels.addCheck, { organizationId, siteId: args.siteId });

        if (!state.allowed) {
            throw planLimitError("the plan does not include alerts");
        }

        if (!state.siteOk) {
            throw new LunoraError("NOT_FOUND", "site not found");
        }

        if (state.count >= MAX_CHANNELS) {
            throw planLimitError(`an organization may have ${MAX_CHANNELS} channels`);
        }

        if (!(await isSecretBoxAvailable(ctx))) {
            throw new LunoraError("SERVICE_UNAVAILABLE", "channels cannot be stored here yet");
        }

        const stored: Stored = {};
        let canonical: string;
        let host: string;

        if (args.kind === "telegram") {
            const token = (args.token ?? "").trim();
            const chatId = (args.chatId ?? "").trim();

            if (!isTelegramToken(token)) {
                throw refuse("token");
            }

            if (!isTelegramChat(chatId)) {
                throw refuse("chat");
            }

            Object.assign(stored, { chatId, token });
            canonical = `${token}\n${chatId}`;
            host = "api.telegram.org";
        } else {
            const checked = checkChannelUrl(args.kind, args.url ?? "");

            if (!checked.ok) {
                throw refuse(checked.problem);
            }

            // The second layer: the name must resolve, and only to public addresses. No answer is a refusal.
            const addresses = await resolveAddresses(ctx.fetch, checked.url.hostname);

            if (addresses === undefined) {
                throw refuse("dns");
            }

            if (!addresses.every((address) => isPublicAddress(address))) {
                throw refuse("ip");
            }

            canonical = checked.url.toString();
            host = checked.url.hostname;
            stored.url = canonical;
        }

        const secret = args.kind === "webhook" ? newWebhookSecret() : undefined;

        if (secret !== undefined) {
            stored.secret = secret;
        }

        // The sealed text is bound to a reference made now, because the row's own id exists only after the insert.
        const ref = crypto.randomUUID();
        let sealed: string;

        try {
            sealed = await seal(ctx, SEAL_KIND, ref, JSON.stringify(stored));
        } catch (error) {
            if (error instanceof Error && error.message === SECRET_BOX_UNAVAILABLE) {
                throw new LunoraError("SERVICE_UNAVAILABLE", "channels cannot be stored here yet");
            }

            throw error;
        }

        await rehashStale(ctx, organizationId);

        const id = await ctx.runMutation(internal.alert_channels.insert, {
            createdBy: userId,
            destination: await keyedHash(ctx, DESTINATION_PURPOSE, destinationText(args.kind, stored)),
            hint: canonical.slice(-4),
            host,
            kind: args.kind,
            organizationId,
            ref,
            sealed,
            siteId: args.siteId,
        });

        ctx.log.info("alert.channel_saved", { kind: args.kind, organizationId });

        return { id, ...(secret === undefined ? {} : { secret }) };
    });

export const remove = rlsMutation
    .input({ channelId: v.id("alert_channels") })
    .use(rateLimit(writeLimiter, "channels", { key: byCaller }))
    .mutation(async ({ args: { channelId }, ctx }): Promise<null> => {
        const { organizationId, userId } = await requireAction(ctx, "alerts.manage");
        const row = await ctx.db.get("alert_channels", channelId);

        if (!row || row.organizationId !== organizationId) {
            throw new LunoraError("NOT_FOUND", "channel not found");
        }

        await ctx.db.delete("alert_channels", channelId);
        await recordActivity(ctx, { action: "alert.channel_removed", actorId: userId, meta: { kind: row.kind }, organizationId, subjectId: String(channelId), subjectType: "alert-channel" });
        ctx.log.info("alert.channel_removed", { kind: row.kind, organizationId });

        return null;
    });

/** Turns a channel on or off. Turning it on starts its count of failures again. */
export const setEnabled = rlsMutation
    .input({ channelId: v.id("alert_channels"), enabled: v.boolean() })
    .use(rateLimit(writeLimiter, "channels", { key: byCaller }))
    .mutation(async ({ args: { channelId, enabled }, ctx }): Promise<null> => {
        const { organizationId } = await requireAction(ctx, "alerts.manage");
        const row = await ctx.db.get("alert_channels", channelId);

        if (!row || row.organizationId !== organizationId) {
            throw new LunoraError("NOT_FOUND", "channel not found");
        }

        await ctx.db.patch("alert_channels", channelId, enabled ? { disabledAt: null, failures: 0 } : { disabledAt: ctx.now });
        ctx.log.info(enabled ? "alert.channel_on" : "alert.channel_off_by_hand", { kind: row.kind, organizationId });

        return null;
    });

/** The channels a run's alert goes to: enabled, for every site or for this one. Sealed, so this is safe to hand to an action. */
export const forAlert = rlsInternalQuery
    .input({ organizationId: v.string(), siteId: v.string() })
    .query(async ({ args: { organizationId, siteId }, ctx }): Promise<{ id: string; kind: ChannelKind; ref: string; sealed: string }[]> => {
        const rows = await ctx.db
            .query("alert_channels")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(MAX_CHANNELS);

        return rows
            .filter((row) => (row.disabledAt === undefined || row.disabledAt === null) && (row.siteId === null || String(row.siteId) === siteId))
            .map((row) => ({ id: String(row._id), kind: row.kind, ref: row.ref, sealed: row.sealed }));
    });

/** The organisation's channels whose destination hash was made under another key (or, before it was keyed, with none): `rehashStale` makes them again. */
export const staleDestinations = rlsInternalQuery
    .input({ keyId: v.string(), organizationId: v.string() })
    .query(async ({ args: { keyId, organizationId }, ctx }): Promise<{ id: string; kind: ChannelKind; ref: string; sealed: string }[]> => {
        const rows = await ctx.db
            .query("alert_channels")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(MAX_CHANNELS);

        return rows.filter((row) => !row.destination.startsWith(`${keyId}.`)).map((row) => ({ id: String(row._id), kind: row.kind, ref: row.ref, sealed: row.sealed }));
    });

/** Writes a channel's destination hash again. A hash another channel of the organisation already holds is left alone: they were duplicates before the hash was keyed. */
export const setDestination = rlsInternalMutation
    .input({ channelId: v.id("alert_channels"), destination: v.string(), organizationId: v.string() })
    .mutation(async ({ args: { channelId, destination, organizationId }, ctx }): Promise<null> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const [row, taken] = await Promise.all([
            ctx.db.get("alert_channels", channelId),
            ctx.db
                .query("alert_channels")
                .withIndex("byOrgDestination", (q) => q.eq("organizationId", organizationId).eq("destination", destination))
                .first(),
        ]);

        if (row && row.organizationId === organizationId && taken === null) {
            await ctx.db.patch("alert_channels", channelId, { destination });
        }

        return null;
    });

/** Whether a run's alert has anywhere to go besides the site's recipients: a mutation (`runs.finish`) asks before it queues the alert. */
export const hasChannel = async (ctx: MutationCtx | QueryCtx, organizationId: string, siteId: string): Promise<boolean> => {
    const rows = await ctx.db
        .query("alert_channels")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(MAX_CHANNELS);

    return rows.some((row) => (row.disabledAt === undefined || row.disabledAt === null) && (row.siteId === null || String(row.siteId) === siteId));
};

/** One channel with what a test needs: its sealed text and the site it speaks for. */
export const forTest = rlsInternalQuery
    .input({ channelId: v.id("alert_channels"), organizationId: v.string() })
    .query(async ({ args: { channelId, organizationId }, ctx }): Promise<{ allowed: boolean; id: string; kind: ChannelKind; locale: "de" | "en"; ref: string; sealed: string; siteId: string; siteName: string } | null> => {
        const row = await ctx.db.get("alert_channels", channelId);

        if (!row || row.organizationId !== organizationId) {
            return null;
        }

        const { plan } = await orgPlan(ctx, organizationId);

        const site = row.siteId === null ? null : await ctx.db.get("sites", row.siteId);

        return { allowed: plan.limits.alerts, id: String(row._id), kind: row.kind, locale: site?.language ?? "de", ref: row.ref, sealed: row.sealed, siteId: row.siteId === null ? "" : String(row.siteId), siteName: site?.name ?? "Lanthari" };
    });

/** Records what a send came to: the receipt, the count of failures in a row, and whether that turned the channel off (once). */
export const recordReceipt = rlsInternalMutation
    .input({ channelId: v.id("alert_channels"), organizationId: v.string(), receipt: v.union(v.literal("ok"), v.literal("gone"), v.literal("rejected"), v.literal("unavailable")) })
    .mutation(async ({ args: { channelId, organizationId, receipt }, ctx }): Promise<{ host: string; kind: ChannelKind; tripped: boolean } | null> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const row = await ctx.db.get("alert_channels", channelId);

        if (!row || row.organizationId !== organizationId) {
            return null;
        }

        const wasOn = row.disabledAt === undefined || row.disabledAt === null;
        const next = advanceBreaker(row.failures, receipt);
        const tripped = wasOn && next.trips;

        await ctx.db.patch("alert_channels", channelId, { failures: next.failures, lastAt: ctx.now, lastStatus: receipt, ...(tripped ? { disabledAt: ctx.now } : {}) });

        if (tripped) {
            ctx.log.info("alert.channel_off", { kind: row.kind, organizationId });
        }

        return { host: row.host, kind: row.kind, tripped };
    });

/** The channel as a target: its sealed text opened. `undefined` when no key opens it (logged with a fixed code, never the text). */
const targetOf = async (ctx: ActionCtx, kind: ChannelKind, ref: string, sealed: string): Promise<ChannelTarget | undefined> => {
    const text = await open(ctx, SEAL_KIND, ref, sealed);

    if (text === undefined) {
        ctx.log.error("alert.channel_unreadable", { code: SECRET_UNREADABLE, kind });

        return undefined;
    }

    try {
        return { kind, ...(JSON.parse(text) as Stored) };
    } catch {
        return undefined;
    }
};

/**
 * Makes the destination hashes the current key has not made again, for a channel added before the hash was keyed or before the key was
 * rotated, so that the same destination is still found when it is added a second time. Needs the sealed address, so it runs in an action.
 */
const rehashStale = async (ctx: ActionCtx, organizationId: string): Promise<void> => {
    const keyId = await currentKeyId(ctx);

    if (keyId === undefined) {
        return;
    }

    const stale = await ctx.runQuery(internal.alert_channels.staleDestinations, { keyId, organizationId });

    await Promise.all(
        stale.map(async (row) => {
            const target = await targetOf(ctx, row.kind, row.ref, row.sealed);

            if (target !== undefined) {
                await ctx.runMutation(internal.alert_channels.setDestination, { channelId: row.id as never, destination: await keyedHash(ctx, DESTINATION_PURPOSE, destinationText(row.kind, target)), organizationId });
            }
        }),
    );
};

const sendDeps = async (ctx: ActionCtx): Promise<SendDeps> => {
    const [{ fetch: engineFetch, secret: engineSecret, url: engineUrl }, testOrigin] = await Promise.all([readEngineLink(ctx, "runs"), import.meta.env.DEV ? readEnv(ctx, "ALERT_CHANNEL_TEST_ORIGIN") : undefined]);

    return {
        deliver: async (input) => callEngineDeliver(engineFetch, engineUrl, input, engineSecret),
        fetch: ctx.fetch,
        now: Date.now,
        ...(testOrigin === undefined ? {} : { testOrigin }),
    };
};

/** Mails the owners and admins that a channel was turned off, once: the call comes only from the send that tripped the breaker. */
const noticeOff = async (ctx: ActionCtx, organizationId: string, channel: { host: string; kind: ChannelKind }): Promise<void> => {
    try {
        const [{ emails, locales, name }, appUrl] = await Promise.all([ownersAndAdmins(organizationId), appBaseUrl(ctx)]);

        for (const to of emails) {
            // The language each person stored; one who never chose gets both.
            const mail = channelOffMail({ host: channel.host, kind: channel.kind, locale: locales?.[to], organizationName: name, settingsUrl: `${appUrl}/settings/notifications` });

            try {
                // eslint-disable-next-line no-await-in-loop -- a handful of owners, one after another, so one failure does not hide the others
                await ctx.runAction(internal.mail.sendEmail, { ...mail, to });
            } catch (error) {
                ctx.log.error("alert.channel_off_mail_failed", { error: errorCodeOf(error), kind: channel.kind, organizationId });
            }
        }
    } catch (error) {
        ctx.log.error("alert.channel_off_notice_failed", { error: errorCodeOf(error), kind: channel.kind, organizationId });
    }
};

/**
 * Sends an alert to each channel, after the mail. Never throws: a channel that cannot be opened or sent to is that channel's
 * receipt and nothing more. Answers the kinds that took the message, for the activity feed.
 */
export const deliverToChannels = async (ctx: ActionCtx, input: { channels: { id: string; kind: ChannelKind; ref: string; sealed: string }[]; message: AlertMessage; organizationId: string }): Promise<ChannelKind[]> => {
    const deps = await sendDeps(ctx);
    const delivered: ChannelKind[] = [];

    await Promise.all(
        input.channels.map(async (channel) => {
            try {
                const target = await targetOf(ctx, channel.kind, channel.ref, channel.sealed);
                const { receipt } = target === undefined ? { receipt: "rejected" as const } : await sendToChannel(target, input.message, deps);
                const result = await ctx.runMutation(internal.alert_channels.recordReceipt, { channelId: channel.id as never, organizationId: input.organizationId, receipt });

                if (receipt === "ok") {
                    delivered.push(channel.kind);
                }

                if (receipt !== "ok") {
                    ctx.log.error("alert.channel_delivery_failed", { channelId: channel.id, event: input.message.event, kind: channel.kind, organizationId: input.organizationId, receipt, runId: input.message.runId });
                }

                if (result?.tripped === true) {
                    await noticeOff(ctx, input.organizationId, result);
                }
            } catch (error) {
                ctx.log.error("alert.channel_failed", { error: errorCodeOf(error), kind: channel.kind, organizationId: input.organizationId });
            }
        }),
    );

    return delivered;
};

/** "Test senden": one sample message to one channel, its receipt shown. It counts like a real send, so a dead address is found and turned off here too. */
export const test = action
    .input({ channelId: v.id("alert_channels") })
    .use(channelLimit)
    .action(async ({ args: { channelId }, ctx }): Promise<{ receipt: "gone" | "ok" | "rejected" | "unavailable"; status: number }> => {
        const { organizationId } = await requireAction(ctx, "alerts.manage");
        const channel = await ctx.runQuery(internal.alert_channels.forTest, { channelId, organizationId });

        if (channel === null) {
            throw new LunoraError("NOT_FOUND", "channel not found");
        }

        // Alerts are part of the plan at send time, a test included: a downgraded organisation sends nothing.
        if (!channel.allowed) {
            throw planLimitError("the plan does not include alerts");
        }

        const target = await targetOf(ctx, channel.kind, channel.ref, channel.sealed);

        if (target === undefined) {
            throw new LunoraError("UNPROCESSABLE", "the stored address cannot be read: add the channel again");
        }

        const appUrl = await appBaseUrl(ctx);
        const outcome = await sendToChannel(
            target,
            {
                event: "alert.test",
                findings: [],
                host: channel.siteName,
                locale: channel.locale,
                reportUrl: channel.siteId === "" ? `${appUrl}/sites` : `${appUrl}/sites/${channel.siteId}`,
                runId: "test",
                siteId: channel.siteId,
                siteName: channel.siteName,
            },
            await sendDeps(ctx),
        );
        const result = await ctx.runMutation(internal.alert_channels.recordReceipt, { channelId, organizationId, receipt: outcome.receipt });

        if (result?.tripped === true) {
            await noticeOff(ctx, organizationId, result);
        }

        ctx.log.info("alert.channel_tested", { kind: channel.kind, organizationId, receipt: outcome.receipt });

        if (outcome.receipt !== "ok") {
            ctx.log.error("alert.channel_delivery_failed", { channelId, event: "alert.test", kind: channel.kind, organizationId, receipt: outcome.receipt, runId: "test" });
        }

        return outcome;
    });
