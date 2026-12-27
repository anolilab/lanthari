/**
 * Sites and their pinned pages, per organisation shard.
 *
 * Every function names an action from `lunora/authz.ts` and goes through
 * `requireAction`, so the role matrix lives in one table. Everything here runs on
 * the caller's own organisation shard (`{ shardKey: organizationId }`).
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";
import { internal } from "#lunora/_generated/internal.js";
import { v } from "#lunora/_generated/server.js";

import { clientNameOf, clientNames, clientsByName, resolveSiteClient } from "./client-records.js";
import { requireAction } from "./authz.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { cadenceMs, cancelSchedule, scheduleActive, scheduleNext } from "./runs.js";
import type { PlanLimits } from "./plans.js";
import { cadenceAllowed, MAX_SITES } from "./plans.js";
import type { Coverage } from "./lib/a11y-rotation.js";
import { coverageFor } from "./lib/a11y-rotation.js";
import { scopeOf } from "./lib/bfsg-scope.js";
import { areaOf, euTargetOf, LEGAL_AREAS } from "./lib/legal-area.js";
import { readLegalAreaEnabled, readLegalAreaFlags } from "./lib/legal-area-flags.js";
import { enforceEffective, ensureEnforced as ensureEnforcedFor } from "./lib/enforce.js";
import { eraseCheckHeader } from "./lib/check-header-erase.js";
import { eraseLogin } from "./lib/login-erase.js";
import { clientNameKey } from "./lib/client-name.js";
import { orgPlan } from "./lib/org-plan.js";
import { ROOT_SHARD } from "./lib/platform-admin.js";
import { normalizeSiteAddress, sameOriginPath } from "./lib/site-address.js";
import { MAX_SITE_NAME } from "./lib/site-list.js";
import { syncReportJob } from "./monthly-report.js";
import { parseIssueTarget } from "./lib/issue.js";
import { recordActivity } from "./saas/index.js";
import { planLimitError, rateLimitedError } from "./lib/refusal.js";
import { rlsInternalMutation, rlsInternalQuery, rlsMutation, rlsQuery } from "./policies/index.js";

const limits = { write: { kind: "token bucket", period: 60_000, rate: 30 } } as const;

const limiter = dbLimiter(limits);

const cadenceValidator = v.union(v.literal("monthly"), v.literal("weekly"), v.literal("daily"));
const severityValidator = v.union(v.literal("high"), v.literal("medium"), v.literal("low"));
const languageValidator = v.union(v.literal("de"), v.literal("en"));
const legalAreaValidator = v.union(...LEGAL_AREAS.map((area) => v.literal(area)));
const bfsgScopeValidator = v.union(v.literal("applies"), v.literal("micro-enterprise"), v.literal("no-consumer-service"), v.literal("unknown"));

/** A setting of a site that records an activity of its own when it changes, instead of being listed in `site.updated`. */
interface OwnActivitySetting {
    action: "site.bfsg_scope_changed" | "site.eu_target_changed" | "site.legal_area_changed";
    /** Puts the new answer into the patch. */
    apply: () => void;
    field: "bfsgScope" | "euTarget" | "legalArea";
    from: string;
    /** Whether the save brings an answer that differs from the stored one. */
    isChanged: boolean;
    /** When the change is refused, and why. */
    refusal?: { message: string; when: () => boolean };
    to: string;
}

const MAX_NAME = MAX_SITE_NAME;
const MAX_RECIPIENTS = 20;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const planLimits = async (ctx: QueryCtx | MutationCtx, organizationId: string): Promise<{ limits: PlanLimits; plan: string; trialEndsAt?: number }> => {
    const { plan, trialEndsAt } = await orgPlan(ctx, organizationId);

    return { limits: plan.limits, plan: plan.id, ...(trialEndsAt === undefined ? {} : { trialEndsAt }) };
};

const MAX_REPORT_RECIPIENTS = 10;

const cleanRecipients = (input: string[], max = MAX_RECIPIENTS): string[] => {
    const seen = new Set<string>();

    for (const raw of input) {
        const email = raw.trim().toLowerCase();

        if (!EMAIL.test(email) || email.length > 254) {
            throw new LunoraError("VALIDATION_ERROR", `"${raw}" is not an email address`);
        }

        seen.add(email);
    }

    if (seen.size > max) {
        throw new LunoraError("VALIDATION_ERROR", `at most ${max} recipients`);
    }

    return [...seen];
};

/** Recipients only make sense where the plan sends alerts; the sender re-checks the plan at send time too. */
const recipientsFor = (planLimit: PlanLimits, input: string[]): string[] => {
    const recipients = cleanRecipients(input);

    if (recipients.length > 0 && !planLimit.alerts) {
        throw planLimitError("alert mails are not part of this plan");
    }

    return recipients;
};

const cleanText = (value: string, max: number, field: string): string => {
    const text = value.trim().replaceAll(/\s+/g, " ");

    if (text.length > max) {
        throw new LunoraError("VALIDATION_ERROR", `${field} is longer than ${max} characters`);
    }

    return text;
};

/** A site of this organisation, or NOT_FOUND. A site id from another organisation's shard cannot resolve here at all. */
const ownSite = async (ctx: QueryCtx | MutationCtx, organizationId: string, siteId: Id<"sites">): Promise<Doc<"sites">> => {
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    return site;
};

const activeSiteCount = async (ctx: QueryCtx | MutationCtx, organizationId: string): Promise<number> => {
    const sites = await ctx.db
        .query("sites")
        .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
        .collect();

    return sites.filter((site) => !site.paused).length;
};

/** A site with its client's name from the clients table, for the screens (the stored site holds only the client's id). */
export type SiteWithClient = Doc<"sites"> & { clientName: string | null };

export interface SiteSummary {
    pages: number;
    site: SiteWithClient;
}

/** The sites of the organisation with their pinned-page counts. Verification tokens are not part of the list. */
export const list = rlsQuery.query(async ({ ctx }): Promise<{ plan: string; planLimits: PlanLimits; sites: SiteSummary[]; trialEndsAt?: number }> => {
    const { organizationId } = await requireAction(ctx, "sites.read");
    const [sites, pages, names, { limits: planLimit, plan, trialEndsAt }] = await Promise.all([
        ctx.db
            .query("sites")
            .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
            .collect(),
        ctx.db
            .query("site_pages")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .collect(),
        clientNames(ctx, organizationId),
        planLimits(ctx, organizationId),
    ]);
    const counts = new Map<string, number>();

    for (const page of pages) {
        counts.set(String(page.siteId), (counts.get(String(page.siteId)) ?? 0) + 1);
    }

    return {
        plan,
        planLimits: planLimit,
        sites: sites.map((site) => ({ pages: counts.get(String(site._id)) ?? 0, site: { ...site, clientName: clientNameOf(site, names) } })),
        // Only while the trial is what gives the plan: the app's banner reads it.
        ...(trialEndsAt === undefined ? {} : { trialEndsAt }),
    };
});

export const get = rlsQuery.input({ siteId: v.id("sites") }).query(async ({ args: { siteId }, ctx }): Promise<{ a11yCoverage?: Coverage; legalAreaEnabled: boolean; legalAreaRules: { at: boolean; ch: boolean }; pages: Doc<"site_pages">[]; planLimits: PlanLimits; site: SiteWithClient }> => {
    const { organizationId } = await requireAction(ctx, "sites.read");
    const [site, pages, names, { limits: planLimit }, legalAreaFlags] = await Promise.all([
        ownSite(ctx, organizationId, siteId),
        ctx.db
            .query("site_pages")
            .withIndex("bySite", (q) => q.eq("siteId", siteId))
            .collect(),
        clientNames(ctx, organizationId),
        planLimits(ctx, organizationId),
        // Whether the settings page shows the legal area, and whether each country has rules of its own yet (it says so when a country without them is chosen);
        // the setting itself is refused while the switch is off (`update`).
        readLegalAreaFlags(ctx),
    ]);
    const a11yCoverage = await coverageFor(ctx, siteId, { address: site.address, cap: planLimit.a11yPages, known: site.pageList?.known });

    return { ...(a11yCoverage === undefined ? {} : { a11yCoverage }), legalAreaEnabled: legalAreaFlags.enabled, legalAreaRules: legalAreaFlags.rules, pages, planLimits: planLimit, site: { ...site, clientName: clientNameOf(site, names) } };
});

/** Checks an address without writing, for the add-site form's inline message. */
export const checkAddress = rlsQuery.input({ address: v.string().max(2048) }).query(async ({ args: { address }, ctx }): Promise<{ host?: string; origin?: string; problem?: string; taken: boolean }> => {
    const { organizationId } = await requireAction(ctx, "sites.read");
    const result = normalizeSiteAddress(address);

    if (!result.ok) {
        return { problem: result.problem, taken: false };
    }

    const clash = await ctx.db
        .query("sites")
        .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId).eq("host", result.host))
        .first();

    return { host: result.host, origin: result.origin, taken: clash !== null };
});

interface NewSite {
    cadence: Doc<"sites">["cadence"];
    clientId: Id<"clients"> | undefined;
    host: string;
    language: Doc<"sites">["language"];
    minAlertSeverity: Doc<"sites">["minAlertSeverity"] | undefined;
    name: string;
    organizationId: string;
    origin: string;
    recipients: string[];
    userId: string;
}

/** Stores a website that the caller has checked, waiting for its proof, and says so in the feed. */
const insertSite = async (ctx: MutationCtx, site: NewSite): Promise<Id<"sites">> => {
    const { cadence, clientId, host, language, minAlertSeverity, name, organizationId, origin, recipients, userId } = site;
    const siteId = await ctx.db.insert("sites", {
        address: origin,
        cadence,
        ...(clientId === undefined ? {} : { clientId }),
        createdAt: ctx.now,
        createdBy: userId,
        host,
        language,
        minAlertSeverity: minAlertSeverity ?? "high",
        name,
        organizationId,
        // Not scheduled until the domain is proven (Part 5): `setPaused(false)` and every run entry point check it.
        pauseReason: "verification",
        paused: true,
        recipients,
        verification: { state: "pending", token: `lanthari-verify-${ctx.newId().replaceAll(/[^a-z0-9]/gi, "").toLowerCase()}` },
    });

    await recordActivity(ctx, { action: "site.created", actorId: userId, meta: { host }, organizationId, subjectId: String(siteId), subjectType: "site" });
    ctx.log.info("site.created", { organizationId, subjectId: String(siteId) });

    return siteId;
};

export const create = rlsMutation
    .input({
        address: v.string().max(2048),
        cadence: cadenceValidator,
        /** The client the website is put under; needs `clients.manage`. */
        clientId: v.optional(v.id("clients")),
        language: languageValidator,
        minAlertSeverity: v.optional(severityValidator),
        name: v.optional(v.string().max(MAX_NAME * 2)),
        recipients: v.optional(v.array(v.string().max(254))),
    })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<Id<"sites">> => {
        const { organizationId, userId } = await requireAction(ctx, "sites.create");
        const address = normalizeSiteAddress(args.address);

        if (!address.ok) {
            throw new LunoraError("VALIDATION_ERROR", `address: ${address.problem}`);
        }

        // A trial that ended without its job is enforced here when this call goes through; one that is refused rolls it back, and the
        // next run of a site (`runs.scheduled`) or the end job holds the sites to the plan.
        await ensureEnforcedFor(ctx, organizationId, cancelSchedule);

        const [{ limits: planLimit }, existing] = await Promise.all([
            planLimits(ctx, organizationId),
            ctx.db
                .query("sites")
                .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
                .collect(),
        ]);

        if (existing.some((site) => site.host === address.host)) {
            throw new LunoraError("CONFLICT", "this site is already in the organization");
        }

        if (existing.length >= planLimit.sites) {
            throw planLimitError(`the plan allows ${planLimit.sites} site(s)`);
        }

        if (!cadenceAllowed(planLimit, args.cadence)) {
            throw planLimitError(`the plan allows a check at most ${planLimit.cadence}`);
        }

        const chosen = await resolveSiteClient(ctx, { clientId: args.clientId, organizationId });
        const name = cleanText(args.name ?? "", MAX_NAME, "name") || address.host;
        const siteId = await insertSite(ctx, {
            cadence: args.cadence,
            clientId: chosen?.clientId ?? undefined,
            host: address.host,
            language: args.language,
            minAlertSeverity: args.minAlertSeverity,
            name,
            organizationId,
            origin: address.origin,
            recipients: recipientsFor(planLimit, args.recipients ?? []),
            userId,
        });

        return siteId;
    });

/**
 * Adds a list of websites, all of them or none: the page has shown what is wrong with a row before it sends the list, so a row that is
 * refused here means the list is out of date. A client is named, not chosen: one the organisation has is taken, another is made.
 */
export const createMany = rlsMutation
    .input({
        cadence: cadenceValidator,
        language: languageValidator,
        sites: v.array(v.object({ address: v.string().max(2048), client: v.optional(v.string().max(MAX_NAME * 2)), name: v.optional(v.string().max(MAX_NAME * 2)) })).max(MAX_SITES),
    })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<{ created: number }> => {
        const { organizationId, userId } = await requireAction(ctx, "sites.create");

        // As in `create`: a trial that ended without its job is enforced before the plan is read.
        await ensureEnforcedFor(ctx, organizationId, cancelSchedule);

        const [{ limits: planLimit }, existing] = await Promise.all([
            planLimits(ctx, organizationId),
            ctx.db
                .query("sites")
                .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
                .collect(),
        ]);

        if (existing.length + args.sites.length > planLimit.sites) {
            throw planLimitError(`the plan allows ${planLimit.sites} site(s)`);
        }

        if (!cadenceAllowed(planLimit, args.cadence)) {
            throw planLimitError(`the plan allows a check at most ${planLimit.cadence}`);
        }

        const hosts = new Set(existing.map((site) => site.host));
        const rows = args.sites.map((row) => {
            const address = normalizeSiteAddress(row.address);

            if (!address.ok) {
                throw new LunoraError("VALIDATION_ERROR", `address: ${address.problem}`);
            }

            if (hosts.has(address.host)) {
                throw new LunoraError("CONFLICT", "a site of the list is already in the organization, or twice in the list");
            }

            hosts.add(address.host);

            return { client: row.client?.trim() ?? "", host: address.host, name: cleanText(row.name ?? "", MAX_NAME, "name") || address.host, origin: address.origin };
        });
        const clients = await clientsByName(ctx, organizationId, rows.flatMap(({ client }) => (client === "" ? [] : [client])));

        await Promise.all(
            rows.map(async ({ client, host, name, origin }) =>
                insertSite(ctx, {
                    cadence: args.cadence,
                    clientId: client === "" ? undefined : clients.get(clientNameKey(client)),
                    host,
                    language: args.language,
                    minAlertSeverity: undefined,
                    name,
                    organizationId,
                    origin,
                    recipients: [],
                    userId,
                }),
            ),
        );

        ctx.log.info("site.list_created", { count: rows.length, organizationId });

        return { created: rows.length };
    });

export interface OpenProof {
    /** When the proof was last looked for. */
    checkedAt?: number;
    host: string;
    name: string;
    siteId: Id<"sites">;
    state: "lost" | "pending";
    token: string;
}

/** The websites without a proof, each with the code that proves it. For the people who may look for a proof: the list of websites is for every role. */
export const openProofs = rlsQuery.query(async ({ ctx }): Promise<OpenProof[]> => {
    const { organizationId } = await requireAction(ctx, "verification.check");
    const sites = await ctx.db
        .query("sites")
        .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
        .collect();

    return sites.flatMap(({ _id, host, name, verification: { checkedAt, state, token } }) => (state === "verified" ? [] : [{ ...(checkedAt === undefined ? {} : { checkedAt }), host, name, siteId: _id, state, token }]));
});

/** The next websites to look for a proof on: without one, not looked at within the cooldown, the ones looked at longest ago first. */
export const nextOpenProofs = rlsInternalQuery.input({ cooldownMs: v.number(), limit: v.number(), organizationId: v.string() }).query(async ({ args: { cooldownMs, limit, organizationId }, ctx }): Promise<Id<"sites">[]> => {
    const sites = await ctx.db
        .query("sites")
        .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
        .collect();
    const startedAt = (site: Doc<"sites">): number => site.verification.checkStartedAt ?? 0;

    return sites
        .filter((site) => site.verification.state !== "verified" && ctx.now - startedAt(site) >= cooldownMs)
        .toSorted((a, b) => startedAt(a) - startedAt(b))
        .slice(0, limit)
        .map((site) => site._id);
});

export const update = rlsMutation
    .input({
        bfsgScope: v.optional(bfsgScopeValidator),
        cadence: v.optional(cadenceValidator),
        /** The client the website is put under, or `null` for none; changing it needs `clients.manage`. */
        clientId: v.optional(v.union(v.id("clients"), v.null())),
        clientReport: v.optional(v.object({ enabled: v.boolean(), recipients: v.array(v.string().max(254)) })),
        /** The owner's statement that a Swiss site is offered to people in the EU or observes them; refused unless `LEGAL_AREA_ENABLED=1` and the site's area is Switzerland. */
        euTarget: v.optional(v.boolean()),
        issueTarget: v.optional(v.union(v.string().max(300), v.null())),
        language: v.optional(languageValidator),
        /** Whose law binds the site; refused unless `LEGAL_AREA_ENABLED=1`. */
        legalArea: v.optional(legalAreaValidator),
        minAlertSeverity: v.optional(severityValidator),
        name: v.optional(v.string().max(MAX_NAME * 2)),
        recipients: v.optional(v.array(v.string().max(254))),
        /** The mail after each scheduled check, which a plan without alerts gets (`lunora/result-mails.ts`). */
        resultMail: v.optional(v.boolean()),
        siteId: v.id("sites"),
    })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<null> => {
        const { organizationId, userId } = await requireAction(ctx, "sites.update");
        const [site, { limits: planLimit }] = await Promise.all([ownSite(ctx, organizationId, args.siteId), planLimits(ctx, organizationId)]);
        const patch: Partial<Doc<"sites">> = {};

        if (args.cadence !== undefined) {
            if (!cadenceAllowed(planLimit, args.cadence)) {
                throw planLimitError(`the plan allows a check at most ${planLimit.cadence}`);
            }

            patch.cadence = args.cadence;
        }

        if (args.name !== undefined) {
            patch.name = cleanText(args.name, MAX_NAME, "name") || site.host;
        }

        // Who sees the website follows its client; a form that sends the website's own client back changes nothing and needs
        // no more than `sites.update`.
        const chosen = await resolveSiteClient(ctx, {
            clientId: args.clientId,
            current: site,
            organizationId,
        });

        if (args.clientReport !== undefined) {
            const recipients = cleanRecipients(args.clientReport.recipients, MAX_REPORT_RECIPIENTS);

            // Off with an empty list is always allowed; anything else is part of the plans that send mail.
            if ((args.clientReport.enabled || recipients.length > 0) && !planLimit.alerts) {
                throw planLimitError("the monthly client report is part of the Pro and Agency plans");
            }

            patch.clientReport = { enabled: args.clientReport.enabled, recipients };
        }

        // Without a list of its own the report goes to the contacts of the website's client, which only the plan with clients has;
        // so a report that is on needs a list, or a client on that plan. Checked whenever the report or the client changes.
        const report = patch.clientReport ?? site.clientReport;
        const reachesContacts = (chosen === undefined ? site.clientId : chosen.clientId) != null && planLimit.whiteLabel;

        if ((patch.clientReport !== undefined || chosen !== undefined) && report?.enabled === true && report.recipients.length === 0 && !reachesContacts) {
            throw new LunoraError("VALIDATION_ERROR", "clientReport: add at least one recipient before switching it on");
        }

        if (args.issueTarget !== undefined) {
            // Empty or null clears it; anything else must be a repository or project this module can parse.
            const parsed = args.issueTarget === null || args.issueTarget.trim() === "" ? null : parseIssueTarget(args.issueTarget);

            if (parsed === undefined) {
                throw new LunoraError("VALIDATION_ERROR", "issueTarget: not a GitHub repository or a GitLab project address");
            }

            patch.issueTarget = parsed;
        }

        if (args.language !== undefined) {
            patch.language = args.language;
        }

        if (args.minAlertSeverity !== undefined) {
            patch.minAlertSeverity = args.minAlertSeverity;
        }

        if (args.recipients !== undefined) {
            patch.recipients = recipientsFor(planLimit, args.recipients);
        }

        if (args.resultMail !== undefined) {
            patch.resultMail = args.resultMail;
        }

        // The settings that have an activity of their own. The form sends every field on every save: only a changed answer is stored and recorded. The rule texts of each
        // country are approved before customers see the area, so while the switch is off the mutation refuses it, whatever a client sends; the statement about the EU
        // is for a Swiss site, judged by the area this save sets.
        const areaEnabled = await readLegalAreaEnabled(ctx);
        const scopeBefore = scopeOf(site);
        const areaBefore = areaOf(site);
        const euBefore = euTargetOf(site);
        const answers: OwnActivitySetting[] = [
            {
                action: "site.bfsg_scope_changed",
                apply: () => {
                    patch.bfsgScope = args.bfsgScope;
                },
                field: "bfsgScope",
                from: scopeBefore,
                isChanged: args.bfsgScope !== undefined && args.bfsgScope !== scopeBefore,
                to: String(args.bfsgScope),
            },
            {
                action: "site.legal_area_changed",
                apply: () => {
                    patch.legalArea = args.legalArea;
                },
                field: "legalArea",
                from: areaBefore,
                isChanged: args.legalArea !== undefined && args.legalArea !== areaBefore,
                refusal: { message: "the legal area cannot be set yet", when: () => !areaEnabled },
                to: String(args.legalArea),
            },
            {
                action: "site.eu_target_changed",
                apply: () => {
                    patch.euTarget = args.euTarget;
                },
                field: "euTarget",
                from: String(euBefore),
                isChanged: args.euTarget !== undefined && args.euTarget !== euBefore,
                refusal: { message: "the statement about the EU cannot be set yet", when: () => !areaEnabled || (patch.legalArea ?? areaBefore) !== "ch" },
                to: String(args.euTarget),
            },
        ];
        const changed = answers.filter((answer) => answer.isChanged);

        for (const answer of changed) {
            if (answer.refusal?.when() === true) {
                throw new LunoraError("UNPROCESSABLE", answer.refusal.message);
            }

            answer.apply();
        }

        if (chosen !== undefined) {
            patch.clientId = chosen.clientId;
        }

        await ctx.db.patch("sites", args.siteId, patch);

        // The report's chain follows the switch: started when it goes on (or is on without a job), stopped when it goes off.
        if (patch.clientReport !== undefined && (patch.clientReport.enabled !== (site.clientReport?.enabled === true) || (patch.clientReport.enabled && typeof site.reportJobId !== "string"))) {
            await syncReportJob(ctx, { ...site, clientReport: patch.clientReport });
        }

        if (patch.cadence !== undefined && patch.cadence !== site.cadence && !site.paused && site.verification.state === "verified") {
            await scheduleNext(ctx, site, cadenceMs(patch.cadence));
        }

        const fields = Object.keys(patch).filter((field) => !answers.some((answer) => answer.field === field));

        for (const answer of changed) {
            await recordActivity(ctx, {
                action: answer.action,
                actorId: userId,
                meta: { from: answer.from, to: answer.to },
                organizationId,
                subjectId: String(args.siteId),
                subjectType: "site",
            });
        }

        if (fields.length > 0 || changed.length === 0) {
            await recordActivity(ctx, {
                action: "site.updated",
                actorId: userId,
                meta: { fields },
                organizationId,
                subjectId: String(args.siteId),
                subjectType: "site",
            });
        }

        ctx.log.info("site.updated", { organizationId, subjectId: String(args.siteId) });

        return null;
    });

export const setPaused = rlsMutation
    .input({ paused: v.boolean(), siteId: v.id("sites") })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args: { paused, siteId }, ctx }): Promise<null> => {
        const { organizationId, userId } = await requireAction(ctx, "sites.pause");
        const site = await ownSite(ctx, organizationId, siteId);

        if (!paused) {
            if (site.verification.state !== "verified") {
                throw new LunoraError("UNPROCESSABLE", "verify the domain before the site is scheduled");
            }

            const { limits: planLimit } = await planLimits(ctx, organizationId);

            if ((await activeSiteCount(ctx, organizationId)) >= planLimit.sites) {
                throw planLimitError(`the plan allows ${planLimit.sites} active site(s)`);
            }
        }

        await ctx.db.patch("sites", siteId, paused ? { pauseReason: "owner", paused: true } : { pauseReason: null, paused: false });

        if (paused) {
            await cancelSchedule(ctx, site);
        } else if (site.paused) {
            await scheduleActive(ctx, site);
        }

        await recordActivity(ctx, {
            action: paused ? "site.paused" : "site.resumed",
            actorId: userId,
            organizationId,
            subjectId: String(siteId),
            subjectType: "site",
        });
        ctx.log.info(paused ? "site.paused" : "site.resumed", { organizationId, subjectId: String(siteId) });

        return null;
    });

export const remove = rlsMutation
    .input({ siteId: v.id("sites") })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args: { siteId }, ctx }): Promise<null> => {
        const { organizationId, userId } = await requireAction(ctx, "sites.remove");
        const [site, pages, channels] = await Promise.all([
            ownSite(ctx, organizationId, siteId),
            ctx.db
                .query("site_pages")
                .withIndex("bySite", (q) => q.eq("siteId", siteId))
                .collect(),
            // The channels made for this site alone go with it: their address and secret are credentials nobody needs any more.
            ctx.db
                .query("alert_channels")
                .withIndex("bySite", (q) => q.eq("siteId", siteId))
                .collect(),
        ]);

        await Promise.all([...pages.map((page) => ctx.db.delete("site_pages", page._id)), ...channels.map((row) => ctx.db.delete("alert_channels", row._id))]);
        // The test account's login goes with the site: its password is a credential nobody needs any more.
        await eraseLogin(ctx, organizationId, siteId, "site-removed", userId);
        await eraseCheckHeader(ctx, organizationId, siteId);
        await Promise.all([site.scheduledJobId, site.recheckJobId, site.reportJobId].filter((jobId) => typeof jobId === "string").map((jobId) => ctx.scheduler.cancel(jobId)));

        await ctx.db.delete("sites", siteId);
        // Its runs and reports go with it, in batches (a daily site over two years has hundreds).
        await ctx.scheduler.runAfter(0, internal.runs.eraseSiteRuns, { organizationId, siteId }, { shardKey: organizationId });
        await recordActivity(ctx, {
            action: "site.removed",
            actorId: userId,
            meta: { host: site.host },
            organizationId,
            subjectId: String(siteId),
            subjectType: "site",
        });
        ctx.log.info("site.removed", { organizationId, subjectId: String(siteId) });

        return null;
    });

export const addPage = rlsMutation
    .input({ path: v.string().max(1024), siteId: v.id("sites") })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args: { path, siteId }, ctx }): Promise<Id<"site_pages">> => {
        const { organizationId, userId } = await requireAction(ctx, "pages.manage");
        const site = await ownSite(ctx, organizationId, siteId);
        const clean = sameOriginPath(site.address, path);

        if (clean === undefined) {
            throw new LunoraError("VALIDATION_ERROR", "the page must be an address on this site");
        }

        const [{ limits: planLimit }, pages] = await Promise.all([
            planLimits(ctx, organizationId),
            ctx.db
                .query("site_pages")
                .withIndex("bySite", (q) => q.eq("siteId", siteId))
                .collect(),
        ]);

        if (pages.some((page) => page.path === clean)) {
            throw new LunoraError("CONFLICT", "this page is already pinned");
        }

        if (pages.length >= planLimit.pinnedPagesPerSite) {
            throw planLimitError(`the plan allows ${planLimit.pinnedPagesPerSite} pinned page(s) per site`);
        }

        const pageId = await ctx.db.insert("site_pages", { createdAt: ctx.now, organizationId, path: clean, siteId });

        await recordActivity(ctx, {
            action: "page.pinned",
            actorId: userId,
            meta: { path: clean },
            organizationId,
            subjectId: String(siteId),
            subjectType: "site",
        });
        ctx.log.info("page.pinned", { organizationId, subjectId: String(siteId) });

        return pageId;
    });

export const removePage = rlsMutation
    .input({ pageId: v.id("site_pages") })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args: { pageId }, ctx }): Promise<null> => {
        const { organizationId, userId } = await requireAction(ctx, "pages.manage");
        const page = await ctx.db.get("site_pages", pageId);

        if (!page || page.organizationId !== organizationId) {
            throw new LunoraError("NOT_FOUND", "page not found");
        }

        await ctx.db.delete("site_pages", pageId);
        await recordActivity(ctx, {
            action: "page.unpinned",
            actorId: userId,
            meta: { path: page.path },
            organizationId,
            subjectId: String(page.siteId),
            subjectType: "site",
        });
        ctx.log.info("page.unpinned", { organizationId, subjectId: String(page.siteId) });

        return null;
    });

/**
 * Called by the root with this organisation's `shardKey` (a scheduled job) when its plan changes.
 * Sites over the new limit are paused, newest first, and never deleted; the owner picks which stay (Part 10).
 */
export const applyPlan = rlsInternalMutation
    .input({ asOf: v.number(), organizationId: v.string(), plan: v.string() })
    .mutation(async ({ args: { asOf, organizationId, plan }, ctx }): Promise<{ paused: number }> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const row = await ctx.db
            .query("org_settings")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first();

        if (row && row.planAsOf > asOf) {
            return { paused: 0 };
        }

        if (row) {
            await ctx.db.patch("org_settings", row._id, { plan, planAsOf: asOf });
        } else {
            await ctx.db.insert("org_settings", { organizationId, plan, planAsOf: asOf });
        }

        return enforceEffective(ctx, organizationId, cancelSchedule, row);
    });

/** What a change of the trial is called in the feed. */
const trialEvents = { ended: "plan.trial_ended", extended: "plan.trial_extended", started: "plan.trial_started" } as const;

/**
 * Called by the root with this organisation's `shardKey` (a scheduled job) when its trial starts, ends or changes. The root's
 * `trials` row is the truth: this stores its end and holds the sites to the plan that derives from it. `version` is the
 * row's `updatedAt`, so a push landing late cannot undo a newer one.
 */
export const applyTrial = rlsInternalMutation
    .input({
        event: v.optional(v.union(v.literal("started"), v.literal("ended"), v.literal("extended"))),
        organizationId: v.string(),
        reason: v.optional(v.union(v.literal("expired"), v.literal("admin"), v.literal("host"))),
        trialEndsAt: v.union(v.number(), v.null()),
        version: v.number(),
    })
    .mutation(async ({ args: { event, organizationId, reason, trialEndsAt, version }, ctx }): Promise<{ paused: number }> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const row = await ctx.db
            .query("org_settings")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first();

        if (row?.trialVersion !== undefined && row.trialVersion > version) {
            return { paused: 0 };
        }

        if (row) {
            await ctx.db.patch("org_settings", row._id, { trialEndsAt, trialVersion: version });
        } else {
            await ctx.db.insert("org_settings", { organizationId, plan: "free", planAsOf: 0, trialEndsAt, trialVersion: version });
        }

        if (event !== undefined) {
            await recordActivity(ctx, {
                action: trialEvents[event],
                actorId: "system",
                meta: { ...(event === "ended" ? { reason: reason ?? "expired" } : { endsAt: trialEndsAt }) },
                organizationId,
                subjectType: "billing",
            });
        }

        return enforceEffective(ctx, organizationId, cancelSchedule, row);
    });

const RECHECK_MS = 7 * 24 * 60 * 60 * 1000;
const RETRY_MS = 24 * 60 * 60 * 1000;

/** What the proof check needs: the host and the token, for a site of the caller's own organisation. Internal; the action checks the role first. */
export const verificationTarget = rlsInternalQuery
    .input({ organizationId: v.string(), siteId: v.id("sites") })
    .query(async ({ args: { organizationId, siteId }, ctx }): Promise<{ host: string; state: "lost" | "pending" | "verified"; token: string }> => {
        const site = await ownSite(ctx, organizationId, siteId);

        return { host: site.host, state: site.verification.state, token: site.verification.token };
    });

/**
 * Takes the right to check a site now. The check and the reservation are one transaction, so two requests
 * racing for the same site cannot both pass: one per site per half minute, whoever asks.
 */
export const reserveCheck = rlsInternalMutation
    .input({ cooldownMs: v.number(), organizationId: v.string(), siteId: v.id("sites") })
    .mutation(async ({ args, ctx }): Promise<{ host: string; state: "lost" | "pending" | "verified"; token: string }> => {
        const site = await ownSite(ctx, args.organizationId, args.siteId);
        const started = site.verification.checkStartedAt;

        if (started !== undefined && ctx.now - started < args.cooldownMs) {
            throw rateLimitedError("this site was checked a moment ago; wait half a minute");
        }

        await ctx.db.patch("sites", args.siteId, { verification: { ...site.verification, checkStartedAt: ctx.now } });

        return { host: site.host, state: site.verification.state, token: site.verification.token };
    });

/**
 * Stores the outcome of a proof check. A pending site becomes verified (and is resumed when the plan has room).
 * A verified site that fails once keeps its proof and is re-checked tomorrow; a second failure in a row pauses it.
 * Every success schedules the next check a week out, on this organisation's shard.
 */
export const recordVerification = rlsInternalMutation
    .input({
        method: v.optional(v.union(v.literal("dns"), v.literal("meta"), v.literal("file"))),
        ok: v.boolean(),
        organizationId: v.string(),
        siteId: v.id("sites"),
    })
    .mutation(async ({ args, ctx }): Promise<{ state: "lost" | "pending" | "verified" }> => {
        if (ctx.shardKey !== args.organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const site = await ownSite(ctx, args.organizationId, args.siteId);
        const before = site.verification;

        if (typeof site.recheckJobId === "string") {
            await ctx.scheduler.cancel(site.recheckJobId);
        }

        const schedule = (delay: number) =>
            ctx.scheduler.runAfter(delay, internal.verification.recheck, { organizationId: args.organizationId, siteId: args.siteId }, { shardKey: args.organizationId });

        if (args.ok) {
            const { limits: planLimit } = await planLimits(ctx, args.organizationId);
            const resume = site.paused && site.pauseReason === "verification" && (await activeSiteCount(ctx, args.organizationId)) < planLimit.sites;
            const jobId = await schedule(RECHECK_MS);

            await ctx.db.patch("sites", args.siteId, {
                recheckJobId: jobId,
                verification: { checkStartedAt: before.checkStartedAt, checkedAt: ctx.now, method: args.method, state: "verified", token: before.token, verifiedAt: before.verifiedAt ?? ctx.now },
                ...(resume ? { pauseReason: null, paused: false } : {}),
                ...(site.paused && site.pauseReason === "verification" && !resume ? { pauseReason: "plan" as const } : {}),
            });

            // The chain starts when the site is verified and active: the first check in its turn (at once for a single site), then by cadence.
            if (resume || (before.state === "lost" && !site.paused)) {
                await scheduleActive(ctx, { ...site, recheckJobId: jobId });
            }

            if (before.state !== "verified") {
                await recordActivity(ctx, {
                    action: "site.verified",
                    actorId: "system",
                    meta: { host: site.host, method: args.method },
                    organizationId: args.organizationId,
                    subjectId: String(args.siteId),
                    subjectType: "site",
                });
                // A second organisation with a trial that verifies this host loses its trial; the root keeps the hosts.
                await ctx.scheduler.runAfter(0, internal.trials.noteHost, { host: site.host, organizationId: args.organizationId }, { shardKey: ROOT_SHARD });
                await ctx.scheduler.runAfter(0, internal.referrals.noteHost, { host: site.host, organizationId: args.organizationId }, { shardKey: ROOT_SHARD });
            }

            return { state: "verified" };
        }

        if (before.state === "verified" && before.failure === undefined) {
            // One miss is not a loss: a deploy or a resolver hiccup. Look again tomorrow.
            const jobId = await schedule(RETRY_MS);

            await ctx.db.patch("sites", args.siteId, { recheckJobId: jobId, verification: { ...before, checkedAt: ctx.now, failure: "not-found" } });

            return { state: "verified" };
        }

        if (before.state === "verified") {
            await ctx.db.patch("sites", args.siteId, {
                pauseReason: "verification",
                paused: true,
                recheckJobId: null,
                verification: { ...before, checkedAt: ctx.now, failure: "not-found", state: "lost" },
            });
            await cancelSchedule(ctx, site);
            // Without the proof the site is not ours to log in to: the stored login is erased, and the feed says so.
            await eraseLogin(ctx, args.organizationId, args.siteId, "verification-lost");
            await recordActivity(ctx, {
                action: "site.verification_lost",
                actorId: "system",
                meta: { host: site.host },
                organizationId: args.organizationId,
                subjectId: String(args.siteId),
                subjectType: "site",
            });
            

            return { state: "lost" };
        }

        await ctx.db.patch("sites", args.siteId, { recheckJobId: null, verification: { ...before, checkedAt: ctx.now, failure: "not-found" } });

        return { state: before.state };
    });
