// lunora:add:presence:start
import { presence } from "./presence/schema";
// lunora:add:presence:end
// lunora:add:saas:start
import { saas } from "./saas/schema";
// lunora:add:saas:end
// lunora:add:ratelimit:start
import { ratelimit } from "./ratelimit/schema";
// lunora:add:ratelimit:end
import { paymentExtension } from "@lunora/payment";
import { defineSchema, defineTable, v } from "lunorash/server";

import { metricValidator } from "./lib/metrics";

/** One recorded value of a page's fact, with the check that read it. A fact keeps its last three, newest first (`lib/change-watch.ts`). */
const factState = v.object({ at: v.number(), runId: v.id("runs"), value: v.string() });
const textMode = v.union(v.literal("additions"), v.literal("any"), v.literal("off"), v.literal("removals"));

/**
 * Your tables go in the `defineSchema({ … })` call; the kit's arrive through the
 * managed `.extend()` blocks below, which `lunora registry add` maintains.
 *
 * The default export is load-bearing — codegen's generated `app.ts` and
 * `shard.ts` import this module's default.
 */
export default defineSchema({
    /*
     * One row per organisation with a checkout in flight — see `checkout` in
     * `lunora/payment/index.ts`. Root-scoped like the payment tables it guards,
     * and taken inside a mutation, because only a mutation serialises two
     * concurrent purchases; the provider call itself cannot.
     */
    checkout_holds: defineTable({
        expiresAt: v.number(),
        priceId: v.string(),
        referenceId: v.string(),
        url: v.optional(v.string()),
    }).index("byReference", ["referenceId"], { unique: true }),

    /*
     * One row per billing incident the owners were mailed about — see `lunora/billing-notices.ts`. Root-scoped like the
     * payment tables; the unique key is what makes the claim atomic.
     */
    billing_notices: defineTable({
        createdAt: v.number(),
        key: v.string(),
    }).index("byKey", ["key"], { unique: true }),

    /*
     * One row per pending invitation, holding the seat it would take — see
     * `lunora/seats.ts`. Taken inside a mutation for the same reason as a checkout
     * hold: only a mutation serialises two invitations racing for the last seat.
     */
    invitation_holds: defineTable({
        email: v.string(),
        expiresAt: v.number(),
        organizationId: v.string(),
    }).index("byOrganizationEmail", ["organizationId", "email"], { unique: true }),

    /*
     * Fixed-window counters for the public check and the global browser budget. Root-scoped (an anonymous visitor
     * has no organisation). One row per key and window; rows are deleted after they expire. A key that names a visitor carries a keyed hash of
     * the address (`lunora/lib/visitor-hash.ts`), never the address.
     */
    usage_counters: defineTable({
        count: v.number(),
        expiresAt: v.number(),
        key: v.string(),
    })
        .index("byKey", ["key"], { unique: true })
        .index("byExpiry", ["expiresAt"]),

    /*
     * The result of a free check (`lunora/public-checks.ts`): the report the engine made, behind a random link (`token`, 128 bits), for
     * `SNAPSHOT.keepDays` (`expiresAt`); the same address and language within `SNAPSHOT.reuseHours` is answered from it. Root-scoped: the
     * free check has no organisation. Holds a public website's report and no visitor data: no address, no account. Deleted when it expires
     * (`public_checks.prune`, and a read refuses an expired row), or at once for a host (`public_checks.removeHost`).
     */
    public_check_snapshots: defineTable({
        createdAt: v.number(),
        expiresAt: v.number(),
        json: v.string(),
        locale: v.union(v.literal("de"), v.literal("en")),
        origin: v.string(),
        token: v.string(),
    })
        .index("byToken", ["token"], { unique: true })
        .index("byOrigin", ["origin", "locale", "createdAt"])
        .index("byExpiry", ["expiresAt"]),

    /*
     * The websites the free check does not read (`lunora/public-checks.ts`): the answer to the objection of the one who runs a site or whose data
     * is on it. `host` is the bare host (lowercase, punycode, no `www.`); the check refuses it, and its `www.` form, before any engine run or reuse
     * (`lib/public-check.ts`). Written by the operator only (`public_checks.blockHost`, removed by `unblockHost`); root-scoped; holds a website's
     * name and an optional note of the operator, nothing of the visitor. A row stays until it is removed.
     */
    public_check_blocks: defineTable({
        createdAt: v.number(),
        host: v.string(),
        note: v.optional(v.string()),
    }).index("byHost", ["host"], { unique: true }),

    /*
     * Daily counters of product events (`lunora/metrics.ts`, plan 045): a metric name, a UTC calendar day (`YYYY-MM-DD`, 00:00:00.000 to
     * 23:59:59.999 UTC) and a number. Root-scoped. Nothing says whose event it was: no organisation, site, address or person, so nothing
     * of it is personal data and none of it is erased with an account. Deleted after `METRIC_RETENTION_DAYS` (`metrics.prune`).
     */
    daily_counters: defineTable({
        count: v.number(),
        day: v.string(),
        metric: metricValidator,
    }).index("byDayMetric", ["day", "metric"], { unique: true }),

    /*
     * The Pro trial of an organisation (`lunora/trials.ts`): at most one per organisation and one per owner. Root-scoped, like the
     * payment tables; the trial's end is pushed to the organisation's shard (`org_settings.trialEndsAt`). The row stays when
     * the organisation is deleted, so deleting and creating again does not give another trial; it is deleted
     * `TRIAL_RETENTION_DAYS` after the trial's end (`trials.prune`), and from then on a new trial may be given.
     */
    trials: defineTable({
        /** Whether the daily counter has counted this trial's end (`lunora/metrics.ts`): one end per trial, so an extension and a second end count nothing more. */
        endCounted: v.optional(v.boolean()),
        /** When the trial ended, or `null` after an extension cleared it (a patch cannot set a field to `undefined`). */
        endedAt: v.optional(v.union(v.number(), v.null())),
        endedReason: v.optional(v.union(v.literal("expired"), v.literal("admin"), v.literal("host"), v.null())),
        /** When the organisation was deleted: nothing is pushed to a shard that has been erased. */
        deletedAt: v.optional(v.number()),
        endsAt: v.number(),
        locale: v.union(v.literal("de"), v.literal("en")),
        organizationId: v.string(),
        startsAt: v.number(),
        updatedAt: v.number(),
        userId: v.string(),
    })
        .index("byEndsAt", ["endsAt"])
        .index("byOrg", ["organizationId"], { unique: true })
        .index("byUser", ["userId"]),

    /*
     * What a platform admin set as the contact caps of an organisation (`lunora/contact-caps.ts`): root-scoped, so the admin screen can
     * read it, and pushed to the organisation's shard (`org_settings.contactCap*`), where the checks run. One row per organisation;
     * `null` is the default.
     */
    contact_caps: defineTable({
        organizationId: v.string(),
        perClient: v.union(v.number(), v.null()),
        perOrganization: v.union(v.number(), v.null()),
        updatedAt: v.number(),
    }).index("byOrg", ["organizationId"], { unique: true }),

    /*
     * The verified sites of organisations that had a trial: a second organisation with a trial that verifies the same host
     * loses its trial at that moment. One row per host; deleted with the organisation's `trials` row (`trials.prune`).
     */
    trial_hosts: defineTable({
        createdAt: v.number(),
        host: v.string(),
        organizationId: v.string(),
    })
        .index("byHost", ["host"], { unique: true })
        .index("byOrg", ["organizationId"]),

    /*
     * Referral links (`lunora/referrals.ts`), all root-scoped like the billing tables. One code per organisation that
     * verified a site; `earnedMinor` and `paidMinor` are running totals of the ledger, written in the same mutation as the
     * row they add up, so the open amount never needs a scan.
     */
    referral_codes: defineTable({
        blocked: v.optional(v.boolean()),
        code: v.string(),
        createdAt: v.number(),
        /** When the organisation was deleted: the code takes no new sign-ups or commission and nothing is written to the feed of the erased organisation. The row stays with its ledger, as a bookkeeping record, and is not payable. */
        deletedAt: v.optional(v.number()),
        earnedMinor: v.number(),
        organizationId: v.string(),
        paidMinor: v.number(),
    })
        .index("byCode", ["code"], { unique: true })
        .index("byOrg", ["organizationId"], { unique: true }),

    /* The verified sites of organisations, for the rule that a referral never counts when both sides verified the same host. */
    org_hosts: defineTable({
        createdAt: v.number(),
        host: v.string(),
        organizationId: v.string(),
    })
        .index("byHost", ["host", "organizationId"], { unique: true })
        .index("byOrg", ["organizationId"]),

    /* Which organisation was referred by whom. Written once, when the organisation is created; only the admin changes it. */
    referrals: defineTable({
        code: v.string(),
        createdAt: v.number(),
        /** When the first paid period of the referred organisation was booked: the 12 months of commission run from it. */
        firstPaidAt: v.optional(v.number()),
        /** Why the referral does not count: both sides verified one host, or the admin blocked a suspect one. */
        excludedReason: v.optional(v.union(v.literal("host"), v.literal("suspect"))),
        /** The email of the user who created the referred organisation, lowercase: kept to spot a referral made by the referrer's own people; `null` once the organisation is deleted. */
        creatorEmail: v.optional(v.union(v.string(), v.null())),
        organizationId: v.string(),
        /** The payer's email as the payment customer holds it, lowercase, read when the first commission is booked. */
        payerEmail: v.optional(v.union(v.string(), v.null())),
        referrerId: v.string(),
        /** `suspect`: a creator or payer email is also a member's of the referrer, so its commission is held off the payable list until the admin decides (`cleared`, or the referral is excluded). */
        review: v.optional(v.union(v.literal("suspect"), v.literal("cleared"))),
    })
        .index("byOrg", ["organizationId"], { unique: true })
        .index("byReferrer", ["referrerId", "createdAt"])
        .index("byReview", ["review", "referrerId"]),

    /*
     * The commission ledger: one row per paid period of a referred organisation, and a negative row per refund. Rows are never
     * changed except `reversedMinor`, the part of a paid row a refund took back. `priceMinor` is the plan's net catalog price at
     * the time of the event, so a later price change does not alter a past row.
     */
    referral_commissions: defineTable({
        amountMinor: v.number(),
        at: v.number(),
        /** Why a negative row exists; `unmatched` is a refund that named no period of the ledger and took nothing back. */
        cause: v.optional(v.union(v.literal("refund"), v.literal("chargeback"), v.literal("host"), v.literal("suspect"), v.literal("unmatched"))),
        createdAt: v.number(),
        currency: v.string(),
        /** `provider:event id`: one row per provider event. */
        eventKey: v.string(),
        kind: v.union(v.literal("paid"), v.literal("refund")),
        /** `YYYY-MM` (UTC) of `at`: the month a payout list groups by. */
        month: v.string(),
        /** Set on a paid row of 0 that records a payment which earned nothing (no plan, outside the 12 months, a referral set aside, the programme off): a refund of that payment is recognised and takes nothing back. */
        notEarned: v.optional(v.union(v.literal("no-plan"), v.literal("outside-window"), v.literal("programme-off"), v.literal("set-aside"))),
        /** The provider's order id of the payment, when an event named it: a refund is matched on it. */
        orderId: v.optional(v.string()),
        /** Written by earlier versions as `<subscription>:<period start>`; `periodStart` replaces it. */
        periodKey: v.optional(v.string()),
        /** The start of the paid billing period, when an event named it. */
        periodStart: v.optional(v.number()),
        planId: v.optional(v.string()),
        priceMinor: v.optional(v.number()),
        referredId: v.string(),
        referrerId: v.string(),
        refundOf: v.optional(v.string()),
        reversedMinor: v.optional(v.number()),
        subscriptionId: v.optional(v.string()),
        /** The provider's transaction id of the payment, when an event named it: a refund is matched on it. */
        transactionId: v.optional(v.string()),
    })
        .index("byEventKey", ["eventKey"], { unique: true })
        .index("byMonth", ["month", "referrerId"])
        .index("byReferred", ["referredId", "at"])
        .index("byReferrer", ["referrerId", "at"])
        .index("bySubscription", ["subscriptionId", "at"]),

    /* A payout the admin made by hand outside the app: the amount, the date and the bank reference. */
    referral_payouts: defineTable({
        adminId: v.string(),
        amountMinor: v.number(),
        createdAt: v.number(),
        paidAt: v.number(),
        reference: v.string(),
        referrerId: v.string(),
    }).index("byReferrer", ["referrerId", "paidAt"]),

    /* A referrer's payout details, sealed with `lib/secret-box.ts` (kind `payout-details`, the organisation id as associated data). */
    payout_details: defineTable({
        organizationId: v.string(),
        sealed: v.string(),
        updatedAt: v.number(),
    }).index("byOrg", ["organizationId"], { unique: true }),

    /*
     * The organisation's plan as its own shard knows it. `saas_organizations` is global
     * and a shard cannot read it, so the root pushes the plan here (a job scheduled with
     * the organisation's `shardKey`) whenever it changes. One row per organisation.
     */
    org_settings: defineTable({
        /** The agency's logo as a data URL the server built from checked bytes (`lunora/lib/logo.ts`); `null` clears it. */
        logo: v.optional(v.union(v.string(), v.null())),
        /** The plan last enforced on the sites (the effective one, trial included), so a read that finds another enforces again. */
        enforcedPlan: v.optional(v.string()),
        /**
         * The history a plan kept before the organisation fell to one that keeps less, each with the day it fell (`lib/billing.ts`): the runs
         * of that longer history are deleted only `DOWNGRADE_HISTORY_GRACE_DAYS` after it. Absent when there was no such change.
         */
        historyHolds: v.optional(v.array(v.object({ at: v.number(), days: v.number() }))),
        /** The most contacts one client may have, as a platform admin set it (`lunora/contact-caps.ts`); `null` or absent for the default. */
        contactCapPerClient: v.optional(v.union(v.number(), v.null())),
        /** The most contacts the organisation may have, as a platform admin set it; `null` or absent for the default. */
        contactCapPerOrganization: v.optional(v.union(v.number(), v.null())),
        /** The `contact_caps.updatedAt` the caps were pushed at, so an older push landing late is dropped. */
        contactCapVersion: v.optional(v.number()),
        organizationId: v.string(),
        /** The PAID plan; Free when nothing is paid. The trial is `trialEndsAt`, and the plan an organisation is held to derives from both. */
        plan: v.string(),
        planAsOf: v.number(),
        /** The name the agency's reports carry instead of the organisation's; `null` clears it. */
        reportName: v.optional(v.union(v.string(), v.null())),
        /** When the Pro trial ends, as the root's `trials` row says; `null` or absent for none. */
        trialEndsAt: v.optional(v.union(v.number(), v.null())),
        /** The `trials.updatedAt` the trial was pushed at, so an older push landing late is dropped. */
        trialVersion: v.optional(v.number()),
    })
        .shardBy("organizationId")
        .index("byOrg", ["organizationId"], { unique: true }),

    /*
     * One site = one origin. Verification is per organisation and site: two agencies
     * verify the same origin separately, and a verified origin of A says nothing
     * about B. `nextRunAt` and `scheduledJobId` belong to the scheduler (Part 7).
     */
    sites: defineTable({
        address: v.string(),
        archivedAt: v.optional(v.number()),
        /**
         * What the owner says about whether the BFSG applies to the site (`lib/bfsg-scope.ts`): it sets the severity and the wording of the
         * accessibility findings of the next check. Absent means "weiß nicht": the findings stay as the engine reports them.
         */
        bfsgScope: v.optional(v.union(v.literal("applies"), v.literal("micro-enterprise"), v.literal("no-consumer-service"), v.literal("unknown"))),
        /**
         * The visit under the names of AI crawlers (`lib/crawler-visit.ts`): `claimedAt` is when a check last asked the engine to make it (written before the engine is called, so a failed or parallel run does
         * not ask again within 30 days), `last` the result: its time and, for each crawler, one of four outcomes. Enums only, nothing the site sent. Absent: never visited. Optional, so no migration.
         */
        crawlerVisit: v.optional(
            v.object({
                claimedAt: v.number(),
                last: v.optional(
                    v.object({
                        at: v.number(),
                        outcomes: v.array(v.object({ crawler: v.union(v.literal("OAI-SearchBot"), v.literal("PerplexityBot")), outcome: v.union(v.literal("let-in"), v.literal("not-asked"), v.literal("turned-away"), v.literal("unjudged")) })),
                    }),
                ),
            }),
        ),
        cadence: v.union(v.literal("monthly"), v.literal("weekly"), v.literal("daily")),
        /**
         * Whose law the owner says binds the site (`lib/legal-area.ts`): the engine leaves out the rules that do not apply in it. Absent means
         * Germany. Optional, so no migration: a row without it is read as Germany.
         */
        legalArea: v.optional(v.union(v.literal("at"), v.literal("ch"), v.literal("de"))),
        /**
         * Addresses the owner named for the imprint and the privacy policy when the check finds the wrong page or none: same-site paths (with query).
         * The engine reads them in place of the page a link chooses for that kind. Absent or without a key means the check finds the page itself.
         */
        legalPageUrls: v.optional(
            v.object({
                imprint: v.optional(v.string()),
                privacy: v.optional(v.string()),
            }),
        ),
        /**
         * The owner's statement for a site whose area is Switzerland: it is offered to people in the EU or observes their behaviour, so the GDPR
         * rules run for it too (`lib/legal-area.ts`). Absent means false. Optional, so no migration. Not a finding.
         */
        euTarget: v.optional(v.boolean()),
        /**
         * What the site is told when a page changes between two checks (`lunora/changes.ts`): each kind on or off, the two texts as any
         * change, additions only or removals only, and the owner's own ignore patterns (plain substrings or `^` line prefixes). Absent: all on, texts "any".
         */
        changeWatch: v.optional(
            v.object({
                canonical: v.boolean(),
                ignore: v.array(v.string()),
                imprint: textMode,
                noindex: v.boolean(),
                privacy: textMode,
                status: v.boolean(),
                title: v.boolean(),
                tracking: v.boolean(),
            }),
        ),
        /**
         * The client this site belongs to (`clients`). `null` clears it: a patch cannot set a field to `undefined`. Who may see the
         * site follows from it (`client_contacts`).
         */
        clientId: v.optional(v.union(v.id("clients"), v.null())),
        createdAt: v.number(),
        createdBy: v.string(),
        host: v.string(),
        /** The monthly report for the site's client: on or off, and its own list of plain addresses (at most 10). */
        clientReport: v.optional(v.object({ enabled: v.boolean(), recipients: v.array(v.string()) })),
        /** Where "as a task" sends a finding of this site: a GitHub repository or a GitLab project (`lib/issue.ts`); `null` clears it. */
        issueTarget: v.optional(v.union(v.null(), v.object({ kind: v.literal("github"), owner: v.string(), repo: v.string() }), v.object({ host: v.string(), kind: v.literal("gitlab"), path: v.string() }))),
        language: v.union(v.literal("de"), v.literal("en")),
        minAlertSeverity: v.union(v.literal("high"), v.literal("medium"), v.literal("low")),
        name: v.string(),
        nextRunAt: v.optional(v.union(v.number(), v.null())),
        organizationId: v.string(),
        /** Why the site is paused: the owner paused it, the proof was lost, or the plan no longer covers it. */
        pauseReason: v.optional(v.union(v.literal("owner"), v.literal("verification"), v.literal("plan"), v.null())),
        paused: v.boolean(),
        recipients: v.array(v.string()),
        /** How many rows the site's link list holds (`site_links`), kept by every write to them, so the cap needs no count of the rows. */
        linkCount: v.optional(v.number()),
        /**
         * The page list of the site as the last check left it, with its counts, so showing it reads no row: where it came from, how many
         * pages, whether it is cut, and how much of it was read. The counts are kept by every write to the rows (`lib/page-list.ts`).
         */
        pageList: v.optional(
            v.object({
                /** The check whose discovery this is (the run's start). A repeated delivery of it changes nothing. */
                at: v.number(),
                /** Pages whose latest read was on each day of the last 30: the pages checked lately. */
                checkedByDay: v.array(v.object({ count: v.number(), day: v.number() })),
                /** Whole-sitemap discoveries so far: a page is dropped when two in a row did not list it. */
                discovery: v.number(),
                /** What the last whole discovery listed; the next one that lists the same, with no page missing, writes no row. */
                fingerprint: v.optional(v.union(v.string(), v.null())),
                /** The pages the engine said the site has. */
                known: v.number(),
                /** Rows the last discovery did not list, waiting for a second one to drop them. */
                missed: v.number(),
                /** Rows read at least once. */
                read: v.number(),
                /** Rows held, at most 10,000. */
                rows: v.number(),
                sections: v.array(v.object({ count: v.number(), section: v.string() })),
                source: v.union(v.literal("sitemap"), v.literal("links")),
                truncated: v.boolean(),
            }),
        ),
        /** `false`: no mail after a scheduled check (`lunora/result-mails.ts`). Read only on a plan without alerts; unset means on. */
        resultMail: v.optional(v.boolean()),
        /** When the first check of the site was set to start (`firstCheckIn` in `lunora/runs.ts` spaces the next site's first check from it). */
        firstCheckAt: v.optional(v.number()),
        /** The scheduled weekly proof re-check, so removing or re-verifying a site cancels it. */
        recheckJobId: v.optional(v.union(v.string(), v.null())),
        /** The pending job that sends the next monthly report, and when; the chain lives while the report is switched on. */
        reportJobId: v.optional(v.union(v.string(), v.null())),
        reportNextAt: v.optional(v.union(v.number(), v.null())),
        scheduledJobId: v.optional(v.union(v.string(), v.null())),
        /** A summary of the newest finished run, so the lists need no join. */
        lastRun: v.optional(
            v.object({
                at: v.number(),
                counts: v.optional(v.object({ high: v.number(), low: v.number(), medium: v.number() })),
                newCount: v.number(),
                /** The check judged nothing: its address led to another website. Its counts are the earlier ones, carried over. */
                notJudged: v.optional(v.boolean()),
                partial: v.boolean(),
                runId: v.id("runs"),
                state: v.union(v.literal("complete"), v.literal("partial"), v.literal("failed")),
            }),
        ),
        verification: v.object({
            checkedAt: v.optional(v.number()),
            /** When the last check was reserved: a check is allowed to start only half a minute after this. */
            checkStartedAt: v.optional(v.number()),
            failure: v.optional(v.string()),
            method: v.optional(v.union(v.literal("dns"), v.literal("meta"), v.literal("file"))),
            state: v.union(v.literal("pending"), v.literal("verified"), v.literal("lost")),
            token: v.string(),
            verifiedAt: v.optional(v.number()),
        }),
    })
        .shardBy("organizationId")
        .index("byOrgHost", ["organizationId", "host"], { unique: true })
        .index("byOrgClientId", ["organizationId", "clientId"]),

    /*
     * One check of one site. `findings` keeps the key and the headline of each real observation, so a
     * diff against the previous run and an alert need no re-parse; the full report JSON lives in
     * `run_reports`, so a list of runs stays small. A run with anything not tested is `partial` and is
     * shown as such, never as clean.
     */
    runs: defineTable({
        /** How many pages this check's browser scan scanned (the sample's and the batches'); missing when the scan did not run and on checks made before it was kept. */
        a11yScanned: v.optional(v.number()),
        /** Set when this run's alert mail was claimed, so a redelivered queue message sends nothing twice. */
        alertedAt: v.optional(v.union(v.number(), v.null())),
        /** Set when this run's alert to the channels was claimed (`alert_channels`): their own claim, so a mail that fails does not hold them back and a retry of the mail does not send them again. */
        channelsAlertedAt: v.optional(v.number()),
        counts: v.optional(v.object({ high: v.number(), low: v.number(), medium: v.number() })),
        diff: v.optional(
            v.object({
                /** Findings of an earlier check carried into this one because their page was not read again. */
                carried: v.optional(v.number()),
                /** The new findings whose page this check read for the first time: news from a page not seen before, not a regression. */
                firstRead: v.optional(v.array(v.string())),
                fixed: v.array(v.string()),
                /** Findings closed because their rule no longer applies to the site (its legal area changed): not fixed. Missing on checks made before it existed. */
                noLongerApplies: v.optional(v.array(v.string())),
                new: v.array(v.string()),
                rulesChanged: v.boolean(),
                unchanged: v.number(),
            }),
        ),
        error: v.optional(v.string()),
        finishedAt: v.optional(v.number()),
        findings: v.array(
            v.object({
                /** The other pages a finding about one page was compared with. */
                comparedWith: v.optional(v.array(v.string())),
                group: v.string(),
                key: v.string(),
                /** On a finding carried over from an earlier check: when that check ran, and which it was. */
                lastSeenAt: v.optional(v.number()),
                lastSeenRunId: v.optional(v.id("runs")),
                /** The address the page was listed under (the sitemap's), when the finding's `page` is where it ended up after redirects. */
                listedAs: v.optional(v.string()),
                /** The page the finding is about; missing on a finding about the site as a whole. */
                page: v.optional(v.string()),
                /** The pages of a finding that has no page of its own but names its places (an axe rule over several pages), merged across checks: it stays open until none of them still fails (a check that scans some of them drops the ones that pass). */
                places: v.optional(v.array(v.string())),
                /** Set when the finding's pages once outgrew the 100 it keeps and some were forgotten: it is then fixed only when the rotation scanned every page since it was last listed. */
                placesForgotten: v.optional(v.boolean()),
                ruleId: v.string(),
                /** Set while the finding is carried over a change of rules: it was seen under the older rules, so it proves nothing until its page is read again. */
                rulesChanged: v.optional(v.boolean()),
                severity: v.union(v.literal("high"), v.literal("medium"), v.literal("low")),
                title: v.string(),
            }),
        ),
        /** The check judged nothing: its address led to another website (the engine's `other-site`). Its findings are the earlier ones, carried over, and no mail or statement reads it as a result. */
        notJudged: v.optional(v.boolean()),
        notTested: v.optional(v.number()),
        organizationId: v.string(),
        /** How much of the site this check read: the pages it knows of, the pages it read, the ones it chose but did not reach. */
        pages: v.optional(v.object({ known: v.number(), notReached: v.number(), read: v.number() })),
        pagesChecked: v.optional(v.number()),
        partialReasons: v.optional(v.array(v.string())),
        rulesVersion: v.optional(v.number()),
        siteId: v.id("sites"),
        siteVerified: v.boolean(),
        startedAt: v.number(),
        state: v.union(v.literal("running"), v.literal("complete"), v.literal("partial"), v.literal("failed")),
        trigger: v.union(v.literal("manual"), v.literal("schedule")),
    })
        .shardBy("organizationId")
        .index("bySite", ["siteId", "startedAt"])
        .index("byOrg", ["organizationId", "startedAt"]),

    run_reports: defineTable({
        createdAt: v.number(),
        json: v.string(),
        organizationId: v.string(),
        runId: v.id("runs"),
        siteId: v.id("sites"),
    })
        .shardBy("organizationId")
        .index("byRun", ["runId"], { unique: true })
        .index("byOrg", ["organizationId"]),

    /**
     * A finding's triage state on a site, keyed by its anchor (the engine's stable name). No row means open. The state
     * belongs to the site and the finding, not to a run, so "ignored" survives the next check. `reconcileFindings` in
     * `lunora/findings.ts` moves it when a run shows the finding gone or back.
     */
    finding_states: defineTable({
        actorId: v.string(),
        anchor: v.string(),
        /** The member who works on it (an id from the organisation's members); `null` clears it. Independent of `status`. */
        assigneeId: v.optional(v.union(v.string(), v.null())),
        createdAt: v.number(),
        lastSeenRunId: v.optional(v.id("runs")),
        note: v.optional(v.string()),
        organizationId: v.string(),
        reopenedAt: v.optional(v.number()),
        ruleId: v.string(),
        siteId: v.id("sites"),
        status: v.union(v.literal("open"), v.literal("fixed"), v.literal("ignored"), v.literal("false-positive")),
        updatedAt: v.number(),
        /** When a later run proved the fix; `null` once the finding is no longer fixed (a patch clears a field with `null`). */
        verifiedAt: v.optional(v.union(v.number(), v.null())),
    })
        .shardBy("organizationId")
        .index("bySiteAnchor", ["siteId", "anchor"], { unique: true })
        .index("bySiteStatus", ["siteId", "status"])
        // Also the organisation's whole set (its erasure), as a prefix of the key: a second index on the organisation alone would duplicate it.
        .index("byOrgAssignee", ["organizationId", "assigneeId"]),

    /*
     * A person's result for one WCAG criterion that automation cannot check (`lunora/manual-checks.ts`), one row per site and
     * criterion; the history is in the activity feed. It is never part of a run or of the engine's counts. `testerId` is the
     * member who recorded it; `null` once that member has left the organisation.
     */
    manual_checks: defineTable({
        criterion: v.string(),
        /** `null` clears it: a patch cannot set a field to `undefined`. */
        note: v.optional(v.union(v.string(), v.null())),
        organizationId: v.string(),
        /** The page the criterion was tested on, as a path of the site; `null` clears it. */
        pagePath: v.optional(v.union(v.string(), v.null())),
        result: v.union(v.literal("pass"), v.literal("fail"), v.literal("not-applicable")),
        siteId: v.id("sites"),
        testedAt: v.number(),
        testerId: v.union(v.string(), v.null()),
    })
        .shardBy("organizationId")
        .index("bySiteCriterion", ["siteId", "criterion"], { unique: true })
        // Also the organisation's whole set (its erasure), as a prefix of the key.
        .index("byOrgTester", ["organizationId", "testerId"]),

    /*
     * The month's count of checks on request, one row per organisation and month (`lunora/lib/allowance.ts`). It is kept apart from the
     * runs: removing a site deletes its runs, and the checks made on it must still count. Deleted only with the organisation
     * (`privacy.eraseOrganization`); the first check of a new month drops a few rows of earlier months.
     */
    check_allowance: defineTable({
        /** The first millisecond of the month (UTC) the count is for. */
        month: v.number(),
        organizationId: v.string(),
        used: v.number(),
    })
        .shardBy("organizationId")
        .index("byOrgMonth", ["organizationId", "month"], { unique: true }),

    /*
     * The owner's answers for the draft of the accessibility information (`lunora/statement.ts`), one row per site. Only the
     * answers are stored: the draft text is built from them, the latest check and the manual results each time it is shown.
     */
    statement_answers: defineTable({
        contact: v.string(),
        date: v.string(),
        description: v.string(),
        organizationId: v.string(),
        serviceName: v.string(),
        siteId: v.id("sites"),
        updatedAt: v.number(),
    })
        .shardBy("organizationId")
        .index("bySite", ["siteId"], { unique: true })
        .index("byOrg", ["organizationId"]),

    /*
     * One row per site and month whose client report was claimed for sending, so a retried job sends nothing twice. `runId` is
     * the run the report was made from: the next report compares with it.
     */
    client_reports: defineTable({
        claimedAt: v.number(),
        month: v.string(),
        organizationId: v.string(),
        recipients: v.optional(v.number()),
        runId: v.id("runs"),
        sentAt: v.optional(v.number()),
        siteId: v.id("sites"),
    })
        .shardBy("organizationId")
        .index("bySiteMonth", ["siteId", "month"], { unique: true })
        .index("byOrg", ["organizationId"]),

    /*
     * The acceptance made when an organisation was created (`lunora/terms-acceptance.ts`): who created it, the company or trade name
     * they gave, the version of the terms (`TERMS_VERSION`) and when, with the confirmation that they act as a business (§ 14 BGB). One
     * row per organisation. Nothing reads it to decide access; organisations from before it have none. Erased with the organisation.
     */
    terms_acceptances: defineTable({
        acceptedAt: v.number(),
        companyName: v.string(),
        organizationId: v.string(),
        termsVersion: v.string(),
        userId: v.string(),
    })
        .shardBy("organizationId")
        .index("byOrg", ["organizationId"], { unique: true }),

    /*
     * What an organisation's owner answered to a later version of the terms (`lunora/terms-acceptance.ts`, § 9 of the terms): one row per
     * organisation and version. "declined" may become "accepted", never the other way round. Nothing reads it to decide access: without an
     * acceptance the earlier terms go on. Erased with the organisation.
     */
    terms_answers: defineTable({
        answer: v.union(v.literal("accepted"), v.literal("declined")),
        answeredAt: v.number(),
        organizationId: v.string(),
        termsVersion: v.string(),
        userId: v.string(),
    })
        .shardBy("organizationId")
        .index("byOrgVersion", ["organizationId", "termsVersion"], { unique: true }),

    /*
     * A client contact who unsubscribed from the monthly report of one website. Keyed by the person, not the address: addresses
     * live in better-auth, and the person's records go when they leave (`client_contacts`). Per website, as the link in the mail is.
     * Erased with the website, the person and the organisation.
     */
    report_opt_outs: defineTable({
        createdAt: v.number(),
        organizationId: v.string(),
        siteId: v.id("sites"),
        userId: v.string(),
    })
        .shardBy("organizationId")
        .index("bySiteUser", ["siteId", "userId"], { unique: true })
        .index("byOrgUser", ["organizationId", "userId"]),

    /*
     * A client of the agency: a name that websites are put under (`sites.clientId`) and that its contacts see (`client_contacts`).
     * `nameKey` is the name trimmed and lower-cased, so two spellings of one name are one client. Erased with the organisation.
     */
    clients: defineTable({
        createdAt: v.number(),
        name: v.string(),
        nameKey: v.string(),
        organizationId: v.string(),
    })
        .shardBy("organizationId")
        .index("byOrgNameKey", ["organizationId", "nameKey"], { unique: true }),

    /*
     * A person who signs in to the client area for one client and sees every website of it, including ones added later. The only
     * grant of access: a website's client says who sees it, so moving it to another client takes the old contacts' access away in
     * the same write. Erased with the client, the person and the organisation.
     */
    client_contacts: defineTable({
        clientId: v.id("clients"),
        createdAt: v.number(),
        organizationId: v.string(),
        userId: v.string(),
    })
        .shardBy("organizationId")
        .index("byClientUser", ["clientId", "userId"], { unique: true })
        .index("byOrgUser", ["organizationId", "userId"]),

    /*
     * The invitation of a client as the organisation's shard knows it: the clients it gives access to. It is made before the
     * invitation is sent (`clients.invite`), so the caps (contacts per client and per organisation) are counted and held in one
     * mutation, and it is what the acceptance turns into `client_contacts`. One row per address; it lapses with the invitation.
     */
    client_invites: defineTable({
        createdAt: v.number(),
        email: v.string(),
        expiresAt: v.number(),
        invitedBy: v.string(),
        organizationId: v.string(),
        /** The clients the invitation gives access to. */
        clientIds: v.array(v.id("clients")),
    })
        .shardBy("organizationId")
        .index("byOrgEmail", ["organizationId", "email"], { unique: true }),

    /*
     * Every page of a site the check knows of, from its sitemap or the links it followed. Each check reads a part of them: the ones
     * never tried first, then the ones tried longest ago (`lunora/inventory.ts`). Bounded at 10,000 rows a site. A page missing from
     * two whole-sitemap discoveries in a row is dropped. A check writes a row only when it changed.
     */
    site_inventory: defineTable({
        firstSeenAt: v.number(),
        /** The normalised address (`lib/page-key.ts`): one row per page, however the sitemap and the redirects write it. */
        key: v.string(),
        /** When a check last tried to read the page, whether it got an answer or not; 0 until one has. The rotation goes by it. */
        lastAttemptedAt: v.number(),
        /** When a check last read the page; 0 until one has. */
        lastCheckedAt: v.number(),
        lastmod: v.optional(v.string()),
        lastRunId: v.optional(v.id("runs")),
        /** The whole-sitemap discovery that did not list the page; set until a discovery lists it again. */
        missedAt: v.optional(v.union(v.number(), v.null())),
        organizationId: v.string(),
        section: v.string(),
        siteId: v.id("sites"),
        url: v.string(),
    })
        .shardBy("organizationId")
        .index("bySiteKey", ["siteId", "key"], { unique: true })
        .index("bySiteUrl", ["siteId", "url"])
        .index("byAttempted", ["siteId", "lastAttemptedAt"])
        .index("byOrg", ["organizationId"]),

    /*
     * The pages of a site's accessibility rotation (`lunora/lib/a11y-rotation.ts`): when the browser scan last tried each of them and when it
     * last scanned it, so a check reads the ones tried longest ago, and a finding that names its places only keeps a page until a check scans it and finds
     * it clean, or until the page leaves this record. The pages of the authority's sample are in it too (`isSample`), refreshed by every check; they are no part of the plan's
     * rotation size. Bounded by the plan's `a11yPages` (500 at most) plus the sample, the oldest dropped.
     */
    site_a11y_pages: defineTable({
        /** How many checks in a row started the page in the browser and could not scan it (the engine answered, the page did not): at three the page rests (`lib/a11y-rotation.ts`). A scan resets it; a batch that got no answer adds none. Missing is none. */
        failures: v.optional(v.number()),
        isSample: v.boolean(),
        /** The normalised address (`lib/page-key.ts`). */
        key: v.string(),
        /** When a check last started the page in the browser, whether it was scanned or not: a page that never scans goes to the back of the rotation like any other. */
        lastAttemptedAt: v.number(),
        /** When a check last scanned the page. */
        lastScannedAt: v.number(),
        organizationId: v.string(),
        siteId: v.id("sites"),
        url: v.string(),
    })
        .shardBy("organizationId")
        .index("bySiteKey", ["siteId", "key"], { unique: true })
        .index("byOrg", ["organizationId"]),

    /*
     * Every address the pages of a site link to that a check has found, so that the link check goes through all of them in turn, as the
     * page list does for pages (`lunora/lib/link-list.ts`): a check asks for the ones never asked first, then the ones asked longest ago,
     * within a fixed budget, and keeps what it learned. A broken one is sent to every check, so a finding about it stays until it is
     * asked again and answers. Bounded at 5,000 rows a site. A check writes a row only when it asked for it or its pages changed.
     */
    site_links: defineTable({
        /** Why the address is broken, while `state` is `broken`; `null` once it works again (a patch cannot unset a field). */
        broken: v.optional(v.union(v.object({ problem: v.string(), status: v.optional(v.number()) }), v.null())),
        firstSeenAt: v.number(),
        /** The host name, for the cap on the addresses of one other host. */
        host: v.string(),
        /** The normalised address (`lib/page-key.ts`). */
        key: v.string(),
        /** When a check last asked for the address, whether it got an answer or not (0 until one has). The rotation goes by it. */
        lastAttemptedAt: v.number(),
        /** When a check last got an answer that says something about the link: it works, or it is broken, or the answer says nothing. 0 until then. */
        lastCheckedAt: v.number(),
        organizationId: v.string(),
        /** A few of the pages that link to it, as the check wrote their address. */
        pages: v.array(v.string()),
        /** On the site itself, or on another one: the two have a budget each. */
        scope: v.union(v.literal("internal"), v.literal("external")),
        siteId: v.id("sites"),
        state: v.union(v.literal("broken"), v.literal("new"), v.literal("ok"), v.literal("unclear")),
        url: v.string(),
    })
        .shardBy("organizationId")
        .index("bySiteKey", ["siteId", "key"], { unique: true })
        .index("byRotation", ["siteId", "scope", "lastAttemptedAt"])
        .index("byState", ["siteId", "state"])
        .index("byOrg", ["organizationId"]),

    /*
     * A test account's login for one site (`lunora/site-logins.ts`), so the check can read the pages behind it. The username and the
     * password are one text in `sealed`, sealed with `lib/secret-box.ts` (kind `site-login`, the site id as associated data); no query
     * returns it, and only the run's action opens it. `maskedUsername` is made when the details are saved, so showing them opens nothing.
     * The login page and every path are on the site's own origin. A row exists only for a verified site on a plan with logins.
     */
    site_logins: defineTable({
        /**
         * The assurance that the site's operator agreed to the login and that the account is a test account made for the checks, given when the
         * details were saved: when, by whom and under which version of the terms. All three are the server's (`lunora/site-logins.ts`). Absent on a
         * login saved before the assurance was asked for; such a login keeps working.
         */
        assuranceAt: v.optional(v.number()),
        assuranceBy: v.optional(v.string()),
        assuranceTermsVersion: v.optional(v.string()),
        createdBy: v.string(),
        /** Failed logins in a row (a result that is the login's own: not an engine that could not be reached). Two pause the step. */
        failures: v.optional(v.number()),
        lastAt: v.optional(v.number()),
        lastResult: v.optional(v.union(v.literal("captcha"), v.literal("form-not-found"), v.literal("ok"), v.literal("success-check-failed"), v.literal("two-factor"), v.literal("unavailable"), v.literal("unsafe-form"), v.literal("wrong-credentials"))),
        loginUrl: v.string(),
        maskedUsername: v.string(),
        organizationId: v.string(),
        passwordSelector: v.optional(v.string()),
        /** Set when the second failed login in a row paused the step: no run logs in until new details are saved. */
        pausedAt: v.optional(v.number()),
        /** Paths of the pages read behind the login, at most 10, on the site's origin. */
        paths: v.array(v.string()),
        sealed: v.string(),
        siteId: v.id("sites"),
        submitSelector: v.optional(v.string()),
        successCheck: v.object({ kind: v.union(v.literal("selector"), v.literal("url-prefix")), value: v.string() }),
        updatedAt: v.number(),
        usernameSelector: v.optional(v.string()),
    })
        .shardBy("organizationId")
        .index("byOrg", ["organizationId"])
        .index("bySite", ["siteId"], { unique: true }),

    /*
     * The secret value of the header a verified site's checks send to the site's own host (`X-Lanthari-Check`), so the owner can let the check
     * through bot protection (`lunora/check-header.ts`). One row per site. `sealed` is the value, sealed like a stored login (`lib/secret-box.ts`, kind
     * `check-header`, the site id as associated data). A table of its own, so no read of the site, no export, API route, MCP tool, feed entry, run or
     * mail can reach it by accident: only `check-header.ts` and the run's action read it, and only owners and admins see it.
     */
    site_check_headers: defineTable({
        createdAt: v.number(),
        createdBy: v.string(),
        organizationId: v.string(),
        /** When the owner last made a new value; absent for a value never replaced. */
        rotatedAt: v.optional(v.number()),
        sealed: v.string(),
        siteId: v.id("sites"),
    })
        .shardBy("organizationId")
        .index("byOrg", ["organizationId"])
        .index("bySite", ["siteId"], { unique: true }),

    /*
     * What a check read of one page of a site, to tell a change from the check before (`lunora/changes.ts`): its status, title, robots
     * directives, canonical address and tracking vendors, each as its last three recorded values, newest first. A page the check did not
     * read is not touched. `key` is the page's normalised address (`lib/page-key.ts`); `format` is the version of the engine's facts, and a
     * row of another one is taken in as a new baseline. Rows hold the public text of a customer's own page, nothing personal.
     */
    page_facts: defineTable({
        canonical: v.array(factState),
        firstSeenAt: v.number(),
        format: v.number(),
        key: v.string(),
        lastReadAt: v.number(),
        organizationId: v.string(),
        robots: v.array(factState),
        siteId: v.id("sites"),
        status: v.array(factState),
        title: v.array(factState),
        /** The address the page was asked for at the last read. */
        url: v.string(),
        /** The names of the tracking vendors, one per line. */
        vendors: v.array(factState),
    })
        .shardBy("organizationId")
        .index("bySiteKey", ["siteId", "key"], { unique: true })
        .index("bySiteRead", ["siteId", "lastReadAt"])
        .index("byOrg", ["organizationId"]),

    /*
     * The text of a site's privacy policy and imprint at a check, normalised to lines (at most 64 KB). The last three versions of each are
     * kept, one row each; the oldest goes when a new one comes. The site's ignore patterns are applied when two versions are compared, not
     * when one is stored.
     */
    legal_texts: defineTable({
        at: v.number(),
        format: v.number(),
        kind: v.union(v.literal("imprint"), v.literal("privacy")),
        /** The lines of the text, joined by a line feed. */
        lines: v.string(),
        organizationId: v.string(),
        runId: v.id("runs"),
        siteId: v.id("sites"),
        /** The text was longer than the limit; the lines are what fit. */
        truncated: v.boolean(),
        url: v.string(),
    })
        .shardBy("organizationId")
        .index("bySiteKind", ["siteId", "kind", "at"])
        .index("byOrg", ["organizationId"]),

    /*
     * A change a check found on a page: before and after, and for a text the lines that were added and removed (at most 50 each, the
     * counts are the whole). Kept as long as the plan keeps the runs. `fromAt` and `toAt` name the stored text versions the full diff is
     * made from, while they are still kept.
     */
    page_changes: defineTable({
        added: v.array(v.string()),
        addedCount: v.number(),
        after: v.string(),
        at: v.number(),
        before: v.string(),
        fromAt: v.optional(v.number()),
        kind: v.union(v.literal("canonical"), v.literal("imprint"), v.literal("noindex"), v.literal("privacy"), v.literal("status"), v.literal("title"), v.literal("tracking")),
        organizationId: v.string(),
        removed: v.array(v.string()),
        removedCount: v.number(),
        runId: v.id("runs"),
        siteId: v.id("sites"),
        toAt: v.optional(v.number()),
        url: v.string(),
    })
        .shardBy("organizationId")
        .index("byRun", ["runId"])
        .index("bySite", ["siteId", "at"])
        .index("byOrg", ["organizationId"]),

    /*
     * Where an organisation's alerts go besides the mail (`lunora/alert-channels.ts`): a signed webhook, Slack, Teams, Discord,
     * Telegram or Google Chat. Each row is one destination, and its breaker: `failures` counts the sends that failed in a row.
     * The address (or Telegram's bot token and chat id) and a webhook's signing secret are in `sealed`, sealed with
     * `lib/secret-box.ts` (kind `alert-channel`, `ref` as associated data); no query returns them. `host` and `hint` (the last
     * characters) are what the screen shows. `destination` is a hash of the address, so one address is added once.
     */
    alert_channels: defineTable({
        createdAt: v.number(),
        createdBy: v.string(),
        destination: v.string(),
        /** Set when the breaker turned the channel off, or an owner did; a channel sends only while this is empty. */
        disabledAt: v.optional(v.union(v.number(), v.null())),
        failures: v.number(),
        /** The host shown on the screen: the provider's, or the webhook's. */
        host: v.string(),
        /** The last characters of the address, to tell two channels of one provider apart. */
        hint: v.string(),
        kind: v.union(v.literal("discord"), v.literal("googlechat"), v.literal("slack"), v.literal("teams"), v.literal("telegram"), v.literal("webhook")),
        lastAt: v.optional(v.number()),
        lastStatus: v.optional(v.union(v.literal("ok"), v.literal("gone"), v.literal("rejected"), v.literal("unavailable"))),
        organizationId: v.string(),
        /** The id the sealed text is bound to (associated data), made before the row exists. */
        ref: v.string(),
        sealed: v.string(),
        /** The one site the channel is for; `null` is every site of the organisation. */
        siteId: v.union(v.id("sites"), v.null()),
    })
        .shardBy("organizationId")
        .index("byOrg", ["organizationId", "createdAt"])
        .index("byOrgDestination", ["organizationId", "destination"], { unique: true })
        .index("bySite", ["siteId", "createdAt"]),

    /** Pinned pages: same-origin paths always checked besides the engine's sample. */
    site_pages: defineTable({
        createdAt: v.number(),
        organizationId: v.string(),
        path: v.string(),
        siteId: v.id("sites"),
    })
        .shardBy("organizationId")
        .index("bySite", ["siteId", "path"], { unique: true })
        .index("byOrg", ["organizationId"]),
})
    /*
     * The Durable Objects that hold the app's data (the shards, the scheduler, the shard registry) run in the EU. `AdminRevocationDO`
     * is the exception Lunora makes: it records only which named admin tokens were revoked and is not pinned. Set once, before the first
     * deploy: a Durable Object name maps to a different id in each jurisdiction, so changing or removing this later leaves the data
     * where it was and every call resolves to a new, empty object. A literal on purpose: codegen and the deploy's drift gate read it
     * statically. Hand-written `createShardClient` calls pass none: the generated worker declares this value when it loads and the client
     * follows it (`tests/unit/jurisdiction.test.ts` observes the namespace they reach); `getContainer` takes `DO_JURISDICTION`
     * (`lunora/lib/jurisdiction.ts`, kept equal to this line by the same test). Better-auth is in D1 (`alchemy.run.ts`), not in a
     * Durable Object, so there is no `pinAuth` here.
     */
    .jurisdiction("eu")
    .rls("required")
    /*
     * The payment store's tables, as the package's own schema extension: the store
     * reads and writes them as `payment_customers`, `payment_sessions`,
     * `payment_subscriptions`, … — names, columns and indexes that live in
     * `@lunora/payment`, so an upgrade brings a new column with no edit here.
     * Copying them inline instead drifts from what the store writes, and a
     * column type that disagrees (money is stored as numbers) fails every
     * payment write.
     *
     * They are root-scoped rather than `.shardBy("referenceId")`, and that is a
     * deliberate asymmetry with the rest of this app. A provider webhook arrives
     * with no session and no tenant — there is nothing to resolve a shard from —
     * so billing rows live at the root and carry the tenant in `referenceId`
     * instead. The organization id goes in that field (see `lunora/server.ts`),
     * which is what keeps a subscription tenant-scoped logically even though it
     * is not tenant-sharded physically.
     */
    .extend(paymentExtension)
    // lunora:add:ratelimit:start
    .extend(ratelimit.extension)
    // lunora:add:ratelimit:end
    // lunora:add:saas:start
    .extend(saas.extension)
    // lunora:add:saas:end
    // lunora:add:presence:start
    .extend(presence.extension);
// lunora:add:presence:end
