/**
 * What the activity feed may show, and to whom (`lunora/activity.ts`, `lunora/saas/index.ts`).
 */
import type { Action } from "./permissions.js";
import { can } from "./permissions.js";

const OPEN: Action = "activity.read";
const TEAM: Action = "team.activity";

/**
 * What the panel may show, and to whom: each action with the permission it needs and the `meta` fields that leave the
 * server. Anything not listed is not shown. Site, run, finding and alert events are for every role; members, tokens,
 * support visits and billing for those who see the team's activity. No agent's client or token id leaves, only `via`.
 */
export const FEED: Readonly<Record<string, { meta: readonly string[]; needs: Action }>> = {
    // The kind of channel only, never its address.
    "alert.channel_added": { meta: ["kind"], needs: TEAM },
    "alert.channel_removed": { meta: ["kind"], needs: TEAM },
    "alert.sent": { meta: ["channel", "kind", "recipients", "runId"], needs: OPEN },
    "alerts.unsubscribed": { meta: [], needs: OPEN },
    // Clients of the agency (`lunora/clients.ts`): ids and counts only, never an address. For owners and admins.
    "client.caps_changed": { meta: ["perClient", "perOrganization"], needs: TEAM },
    "client.contact_added": { meta: ["clientId"], needs: TEAM },
    "client.contact_ended": { meta: ["clientId"], needs: TEAM },
    "client.deleted": { meta: ["contacts", "sites"], needs: TEAM },
    "client.invited": { meta: ["clientId", "sites"], needs: TEAM },
    "client.joined": { meta: ["clientId"], needs: TEAM },
    "client.removed": { meta: [], needs: TEAM },
    "client.signed_in": { meta: [], needs: TEAM },
    // That a site's check header was made or replaced, and by whom (the actor); never the value.
    "check_header.created": { meta: [], needs: TEAM },
    "check_header.rotated": { meta: [], needs: TEAM },
    // That the organisation's data was exported, and by whom (the actor); nothing of its content.
    "data.exported": { meta: [], needs: TEAM },
    "finding.assigned": { meta: ["anchor", "assigneeId", "via"], needs: OPEN },
    "finding.false-positive": { meta: ["anchor", "via"], needs: OPEN },
    "finding.fixed": { meta: ["anchor", "via"], needs: OPEN },
    "finding.ignored": { meta: ["anchor", "via"], needs: OPEN },
    "finding.reopened": { meta: ["anchor", "via"], needs: OPEN },
    "finding.unassigned": { meta: ["anchor", "via"], needs: OPEN },
    // What happened to a site's login, never the details: the reason a login was erased, and how a test of it came out.
    "login.paused": { meta: [], needs: TEAM },
    "login.removed": { meta: ["reason"], needs: TEAM },
    "login.set": { meta: [], needs: TEAM },
    "login.tested": { meta: ["result"], needs: TEAM },
    // The criterion and the result, never the note or the page: the note is free text.
    "manual_check.recorded": { meta: ["criterion", "result"], needs: OPEN },
    "api.key_created": { meta: [], needs: TEAM },
    "api.key_revoked": { meta: [], needs: TEAM },
    "mcp.token_created": { meta: [], needs: TEAM },
    "mcp.token_revoked": { meta: [], needs: TEAM },
    // Tokens deleted because their person left, was removed, lost the right to make tokens or was admitted again: how many, never which.
    "mcp.tokens_dropped": { meta: ["count"], needs: TEAM },
    "member.left": { meta: [], needs: TEAM },
    "page.pinned": { meta: ["path"], needs: OPEN },
    "page.unpinned": { meta: ["path"], needs: OPEN },
    "payment.failed": { meta: [], needs: TEAM },
    "plan.changed": { meta: ["from", "to"], needs: TEAM },
    "report.branding_changed": { meta: ["fields"], needs: TEAM },
    "referral.commission": { meta: ["amountMinor"], needs: TEAM },
    "referral.paid": { meta: ["amountMinor"], needs: TEAM },
    "referral.signup": { meta: [], needs: TEAM },
    "plan.trial_ended": { meta: ["reason"], needs: TEAM },
    "plan.trial_extended": { meta: ["endsAt"], needs: TEAM },
    "plan.trial_started": { meta: ["endsAt"], needs: TEAM },
    "report.mailed": { meta: ["month", "recipients"], needs: OPEN },
    "report.unsubscribed": { meta: [], needs: OPEN },
    // The owner's answer to a later version of the terms, and which version.
    "terms.accepted": { meta: ["version"], needs: TEAM },
    "terms.declined": { meta: ["version"], needs: TEAM },
    // How many pages a check found changed, never what changed: that is on the site's own "Änderungen" tab.
    "page.changed": { meta: ["count", "runId"], needs: OPEN },
    "run.failed": { meta: ["reason", "runId"], needs: OPEN },
    "run.finished": { meta: ["counts", "newCount", "notTested", "pagesKnown", "pagesRead", "runId", "state"], needs: OPEN },
    "run.started": { meta: ["via"], needs: OPEN },
    // The answer before and after, as codes: it weighs the accessibility findings of the next check.
    "site.bfsg_scope_changed": { meta: ["from", "to"], needs: OPEN },
    "site.created": { meta: ["host"], needs: OPEN },
    // The area before and after, as codes: it decides which rules the next check leaves out.
    "site.legal_area_changed": { meta: ["from", "to"], needs: OPEN },
    // The statement about the EU before and after, as "true" and "false": it decides whether the GDPR rules run for a Swiss site.
    "site.eu_target_changed": { meta: ["from", "to"], needs: OPEN },
    "site.paused": { meta: [], needs: OPEN },
    "site.removed": { meta: ["host"], needs: OPEN },
    "site.resumed": { meta: [], needs: OPEN },
    "site.updated": { meta: ["fields"], needs: OPEN },
    "site.verification_lost": { meta: ["host"], needs: OPEN },
    "site.verified": { meta: ["host", "method"], needs: OPEN },
    "statement.drafted": { meta: ["runId"], needs: OPEN },
    "support.impersonation_started": { meta: [], needs: TEAM },
    "support.impersonation_stopped": { meta: [], needs: TEAM },
};

/** False for an action the feed lists and `orgRole` may not see; an action the feed does not list is not this rule's to judge. */
export const feedAllows = (action: string, orgRole: string | undefined): boolean => {
    const rule = FEED[action];

    return rule === undefined || can(orgRole, rule.needs);
};
