/**
 * Every public procedure of the app, with arguments that pass its validation, for the tests of the client role (plan 027).
 *
 * `tests/unit/client-access.test.ts` fails when a procedure of `lunora/_generated/api.ts` has no row here or a row has no
 * procedure, so a new one cannot ship without being decided; `tests/integration/client-access-live.test.ts` calls each row as a
 * client, on an assigned and on an unassigned site, and as the person it is meant for (the control), so a guard that was
 * removed fails it and a row that is refused for the wrong reason fails it too.
 */

/** The ids a call is made with: a site and a run, which are the client's assigned ones or the unassigned ones, as the test chooses. */
export interface Ids {
    /** An id of a table the client has no business with (a channel, a page, a project): of another organisation, so it names nothing here. */
    foreign: string;
    run: string;
    site: string;
}

export interface Row {
    /** The arguments, which are valid whichever ids are given, and cause no harm when the control runs them with ids that name nothing. */
    args: (ids: Ids) => Record<string, unknown>;
    /**
     * Who passes the guard with these arguments (the control): `owner` is an organisation's owner, `platform` a platform admin,
     * `none` nobody (a share link's pseudo user only). The control must not be refused as FORBIDDEN or UNAUTHORIZED.
     */
    control?: "none" | "owner" | "platform";
    /** A client may call it: `open` on any of its own, `site` and `run` with the id naming a site or a run of the client's. */
    client?: "open" | "run" | "site";
    /** The root shard (billing, referrals, the admin's lists) instead of the organisation's. */
    root?: true;
}

const none = (): Record<string, unknown> => ({});
const site = (ids: Ids): Record<string, unknown> => ({ siteId: ids.site });
const run = (ids: Ids): Record<string, unknown> => ({ runId: ids.run });
const page = { cursor: null, numItems: 5 };

export const PROCEDURES: Readonly<Record<string, Row>> = {
    "activity:forOrganization": { args: none },
    "activity:forRun": { args: run },
    "activity:forSite": { args: site },
    "alert_channels:add": { args: (ids) => ({ kind: "webhook", siteId: ids.site, url: "https://hook.example.invalid/x" }) },
    "alert_channels:list": { args: none },
    "alert_channels:remove": { args: (ids) => ({ channelId: ids.foreign }) },
    "alert_channels:setEnabled": { args: (ids) => ({ channelId: ids.foreign, enabled: false }) },
    "alert_channels:test": { args: (ids) => ({ channelId: ids.foreign }) },
    "api_access:access": { args: none },
    "api_keys:create": { args: () => ({ days: 90, name: "client-matrix", scope: "read" }) },
    "api_keys:list": { args: none },
    "api_keys:revoke": { args: () => ({ id: "nothing" }) },
    "assignees:assign": { args: (ids) => ({ anchor: "x", assigneeId: null, siteId: ids.site }) },
    "assistants:adminOverview": { args: none, control: "platform", root: true },
    "branding:get": { args: none },
    "branding:set": { args: () => ({ reportName: "Matrix" }) },
    "client_records:create": { args: () => ({ name: "Client matrix" }) },
    "client_records:get": { args: (ids) => ({ clientId: ids.foreign }) },
    "client_records:list": { args: none },
    "client_records:remove": { args: (ids) => ({ clientId: ids.foreign }) },
    "client_records:rename": { args: (ids) => ({ clientId: ids.foreign, name: "Client matrix" }) },
    "contact_caps:adminCaps": { args: () => ({ organizationIds: [] }), control: "platform", root: true },
    "contact_caps:adminSet": { args: () => ({ organizationId: "nothing", perClient: null, perOrganization: null }), control: "platform", root: true },
    "changes:list": { args: site },
    "changes:setSettings": {
        args: (ids) => ({
            canonical: true,
            ignore: [],
            imprint: "any",
            noindex: true,
            privacy: "any",
            siteId: ids.site,
            status: true,
            title: true,
            tracking: true,
        }),
    },
    "changes:settings": { args: site },
    "changes:textDiff": { args: (ids) => ({ changeId: ids.foreign }) },
    "check_header:get": { args: site },
    "check_header:rotate": { args: site },
    "clients:addContact": { args: (ids) => ({ clientId: ids.foreign, userId: "nobody" }) },
    "clients:cancelInvite": { args: () => ({ email: "nobody@example.invalid" }) },
    "clients:exportCsv": { args: run, client: "run", control: "none" },
    "clients:findings": { args: site, client: "site", control: "none" },
    "clients:history": { args: (ids) => ({ clientId: ids.foreign }) },
    "clients:invite": { args: (ids) => ({ clientId: ids.foreign, email: "not-an-address" }) },
    "clients:overview": { args: none },
    "clients:removeContact": { args: (ids) => ({ clientId: ids.foreign, userId: "nobody" }) },
    "clients:run": { args: run, client: "run", control: "none" },
    "clients:site": { args: site, client: "site", control: "none" },
    "clients:sites": { args: none, client: "open", control: "none" },
    "data_export:build": { args: none },
    "dev:ageRuns": { args: (ids) => ({ days: 1, siteId: ids.site }) },
    "dev:runScheduledNow": { args: site },
    "dev:seedDemo": { args: () => ({ sites: [] }) },
    "dev:sendClientReportNow": { args: site },
    "dev:skipVerification": { args: site },
    "findings:across": { args: none },
    "findings:exportAcross": { args: () => ({ locale: "de" }) },
    "findings:list": { args: site },
    "findings:setStatus": { args: (ids) => ({ anchor: "x", siteId: ids.site, status: "fixed" }) },
    "findings:setStatusMany": { args: (ids) => ({ items: [{ anchor: "x", siteId: ids.site }], status: "fixed" }) },
    "inventory:list": { args: site },
    "inventory:summary": { args: site },
    "manual_checks:list": { args: site },
    "manual_checks:record": { args: (ids) => ({ criterion: "1.1.1", result: "pass", siteId: ids.site }) },
    "metrics:daily": { args: () => ({ from: "2026-12-01", to: "2026-12-02" }), control: "platform", root: true },
    "payment:adminPastDueSubscriptions": { args: none, control: "platform", root: true },
    "payment:adminSubscriptions": { args: () => ({ paginationOpts: page }), control: "platform", root: true },
    "payment:check": { args: none, root: true },
    "payment:checkout": { args: () => ({ priceId: "prod_nothing" }), root: true },
    "payment:mySubscriptions": { args: none, root: true },
    "payment:portal": { args: none, root: true },
    "presence:heartbeat": { args: () => ({ roomId: "client-matrix", sessionId: "client-matrix" }) },
    "presence:leave": { args: () => ({ roomId: "client-matrix", sessionId: "client-matrix" }) },
    "presence:listPresent": { args: () => ({ roomId: "client-matrix" }) },
    "public_check_admin:adminBlockHost": { args: () => ({ host: "client-matrix.invalid" }), control: "platform", root: true },
    "public_check_admin:adminRecent": { args: () => ({ cursor: null }), control: "platform", root: true },
    "public_check_admin:adminRemoveHost": { args: () => ({ host: "client-matrix.invalid" }), control: "platform", root: true },
    "public_check_admin:adminUnblockHost": { args: () => ({ host: "client-matrix.invalid" }), control: "platform", root: true },
    "referralLink:request": { args: none },
    "referrals:adminBlock": { args: () => ({ blocked: false, organizationId: "nothing" }), control: "platform", root: true },
    "referrals:adminExport": { args: () => ({ month: "2026-01" }), control: "platform", root: true },
    "referrals:adminMarkPaid": { args: () => ({ amountMinor: 0, organizationId: "nothing", paidAt: 0, reference: "x" }), control: "platform", root: true },
    "referrals:adminNames": { args: () => ({ organizationIds: [] }), control: "platform", root: true },
    "referrals:adminPartners": { args: () => ({ month: "2026-01" }), control: "platform", root: true },
    "referrals:adminPayoutDetails": { args: () => ({ organizationId: "nothing" }), control: "platform", root: true },
    "referrals:adminReview": { args: () => ({ decision: "clear", referredId: "nothing" }), control: "platform", root: true },
    "referrals:adminScreen": { args: () => ({ organizationIds: [] }), control: "platform", root: true },
    "referrals:mine": { args: none, root: true },
    "referrals:payoutDetails": { args: none, root: true },
    "referrals:savePayoutDetails": { args: () => ({ holder: "x", iban: "not-an-iban" }), root: true },
    "runs:budget": { args: none },
    "runs:exportCsv": { args: run },
    "runs:exportReport": { args: run },
    "runs:get": { args: run },
    "runs:list": { args: site },
    "runs:sharedReport": { args: none, control: "none" },
    "runs:sharedShotAccess": { args: () => ({ id: "0".repeat(32) }), control: "none" },
    "runs:shotAccess": { args: (ids) => ({ id: "0".repeat(32), runId: ids.run }) },
    "runs:start": { args: site },
    "saas:archiveProject": { args: (ids) => ({ projectId: ids.foreign }) },
    "saas:createProject": { args: () => ({ name: "client-matrix" }) },
    "saas:listOrganizations": { args: () => ({ paginationOpts: page }), control: "platform", root: true },
    "saas:me": { args: none, client: "open", root: true },
    "saas:organizationTotals": { args: none, control: "platform", root: true },
    "saas:overview": { args: none },
    "sharing:share": { args: run },
    "site_logins:get": { args: site },
    "site_logins:remove": { args: site },
    "site_logins:set": {
        args: (ids) => ({
            assuranceGiven: true,
            loginUrl: "https://login.example.invalid/login",
            password: "not-a-password",
            paths: ["/account"],
            siteId: ids.site,
            successCheck: { kind: "url-prefix", value: "/account" },
            username: "nobody",
        }),
    },
    "site_logins:test": { args: site },
    "sites:addPage": { args: (ids) => ({ path: "/matrix", siteId: ids.site }) },
    "sites:checkAddress": { args: () => ({ address: "kunde-matrix.example.de" }) },
    "sites:create": { args: () => ({ address: "localhost", cadence: "monthly", language: "de" }) },
    "sites:createMany": { args: () => ({ cadence: "monthly", language: "de", sites: [{ address: "localhost" }] }) },
    "sites:get": { args: site },
    "sites:list": { args: none },
    "sites:openProofs": { args: none },
    "sites:remove": { args: site },
    "sites:removePage": { args: (ids) => ({ pageId: ids.foreign }) },
    "sites:setPaused": { args: (ids) => ({ paused: true, siteId: ids.site }) },
    "sites:update": { args: (ids) => ({ name: "Matrix", siteId: ids.site }) },
    "statement:draft": { args: (ids) => ({ contact: "a@example.de", date: "2026-01-01", description: "x", serviceName: "x", siteId: ids.site }) },
    "statement:get": { args: site },
    "team:activity": { args: none },
    "terms_acceptance:answer": { args: () => ({ answer: "accepted", version: "2026-01-01" }) },
    "terms_acceptance:pending": { args: none },
    "tokens:create": { args: () => ({ days: 30, name: "client-matrix", write: false }) },
    "tokens:list": { args: none },
    "tokens:revoke": { args: () => ({ id: "nothing" }) },
    "trials:adminEnd": { args: () => ({ organizationId: "nothing" }), control: "platform", root: true },
    "trials:adminExtend": { args: () => ({ days: 1, organizationId: "nothing" }), control: "platform", root: true },
    "trials:adminTrials": { args: () => ({ organizationIds: [] }), control: "platform", root: true },
    "verification:check": { args: site },
    "verification:checkOpen": { args: none },
};

/** The procedures a client may call, as `module.function` (the form of `CLIENT_PROCEDURES`). */
export const clientRows = (): [string, Row][] => Object.entries(PROCEDURES).filter(([, row]) => row.client !== undefined);

/** `clients:sites` as `clients.sites`, the form of `CLIENT_PROCEDURES`. */
export const dotted = (path: string): string => path.replace(":", ".");
