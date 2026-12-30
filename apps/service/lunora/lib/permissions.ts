/**
 * The role matrix as plain data and functions, free of the Worker and `_generated`, so the browser
 * (to hide controls) and the tests can import it. The server enforces it in `lunora/authz.ts`.
 */

export const ROLES = ["owner", "admin", "member", "viewer", "client"] as const;
export type Role = (typeof ROLES)[number];

/**
 * A client of an agency (plan 027): a person who sees the websites of the clients they are a contact of (`client_contacts`), read only, and
 * nothing else. The role is on no row of {@link PERMISSIONS}, so every action refuses it, and `can` refuses it even when
 * the stored role string holds another role next to it: a role string that names `client` is a client's, whole.
 * What a client may call is the explicit list {@link CLIENT_PROCEDURES}; every other procedure refuses it by default.
 */
export const CLIENT_ROLE = "client";

/** Whether the stored role string (possibly comma-joined) names the client role. Such a person has no other role. */
export const isClientRole = (orgRole: string | undefined): boolean => (orgRole?.split(",").some((role) => role.trim() === CLIENT_ROLE) ?? false);

/** By default, at most this many contacts (people with access, invitations included) per client (decision 5 of plan 034). */
export const MAX_CONTACTS_PER_CLIENT = 10;
/** By default, at most this many contacts per organisation, invitations included. Contacts take no seat; this keeps the free access bounded. */
export const MAX_CONTACTS_PER_ORGANIZATION = 100;
/** The most a platform admin can raise the two contact caps to for one organisation. The reads of contacts and invitations are sized from these (`lunora/client-records.ts`). */
export const MAX_CONTACT_CAP_PER_CLIENT = 50;
export const MAX_CONTACT_CAP_PER_ORGANIZATION = 500;
/** At most this many clients an organisation can record (a client with no website is allowed, so the sites' limit does not bound it). */
export const MAX_CLIENT_RECORDS = 100;

/**
 * The procedures a client may call, as `module.function`, and nothing else (deny by default). Each one reduces what it
 * returns to what the client view shows and checks that the site belongs to a client the caller is a contact of (`requireClientSite` in
 * `lunora/authz.ts`), except `saas.me`, which only says who is looking and carries no organisation data.
 * `tests/unit/authz.test.ts` fails when a procedure outside this list lets a client in, and `tests/integration/client-access-live.test.ts`
 * calls every procedure of the app as a client.
 */
export const CLIENT_PROCEDURES: ReadonlyArray<string> = ["clients.exportCsv", "clients.findings", "clients.run", "clients.site", "clients.sites", "saas.me"];

const READ: ReadonlyArray<Role> = ["owner", "admin", "member", "viewer"];
const OPERATE: ReadonlyArray<Role> = ["owner", "admin", "member"];
const MANAGE: ReadonlyArray<Role> = ["owner", "admin"];

/** action → roles that may perform it. */
export const PERMISSIONS = {
    "sites.read": READ,
    /** The activity panel; support visits in it stay with `team.activity`. */
    "activity.read": READ,
    "sites.create": MANAGE,
    "sites.update": MANAGE,
    "sites.pause": MANAGE,
    "sites.remove": MANAGE,
    "pages.manage": MANAGE,
    "runs.read": READ,
    /** The pictures of a run's findings (`/report-shots`): a picture of a customer's page, so a row of its own beside `runs.read`; never an MCP client or an API key. */
    "runs.shots": READ,
    "runs.start": OPERATE,
    "runs.export": OPERATE,
    "runs.share": MANAGE,
    "findings.read": READ,
    "findings.triage": OPERATE,
    /** The draft of the accessibility information (BFSG § 14): the owner's answers and the text built from them. Not open to an MCP client. */
    "statement.draft": OPERATE,
    /** The agency's name and logo on its reports. */
    "report.branding": MANAGE,
    /** Make, list and revoke the organisation's API keys (`lunora/api-keys.ts`). */
    "api.keys": MANAGE,
    "mcp.tokens": MANAGE,
    /** See and revoke every member's personal token, not only one's own. */
    "mcp.tokens.all": ["owner"],
    "verification.check": MANAGE,
    "alerts.manage": MANAGE,
    /** A test account's login for a site: set, test and remove. Owners and admins; never an MCP client or an API key. */
    "logins.manage": MANAGE,
    /** The secret header a verified site's checks send to its own host (`lunora/check-header.ts`): read and make anew. Owners and admins; never an MCP client or an API key. */
    "checkHeader.manage": MANAGE,
    "team.activity": MANAGE,
    /** The export of the organisation's own data as one file (`lunora/data-export.ts`); never an MCP client or an API key. */
    "data.export": MANAGE,
    /** Make, rename and delete clients, put a website under one, invite a client's contacts and remove them (`lunora/client-records.ts`, `lunora/clients.ts`). */
    "clients.manage": MANAGE,
    /** Agree to a later version of the terms, or not (`lunora/terms-acceptance.ts`): it changes the contract, so an owner only; never an MCP client or an API key. */
    "terms.accept": ["owner"],
    /** The referral link and what it earned. */
    "referrals.read": MANAGE,
    /** The referrer's payout details: entered and read by an owner only. */
    "referrals.payout": ["owner"],
} as const satisfies Record<string, ReadonlyArray<Role>>;

export type Action = keyof typeof PERMISSIONS;

/**
 * What an MCP client may do (plan 012, decision 2): read sites, runs and findings, and with `lanthari:write` triage a
 * finding and start a check. Every other action is refused to an MCP identity, whatever the person's role.
 */
export const MCP_READ_ACTIONS: ReadonlySet<Action> = new Set<Action>(["findings.read", "runs.read", "sites.read"]);
export const MCP_WRITE_ACTIONS: ReadonlySet<Action> = new Set<Action>(["findings.triage", "runs.start"]);

/** Whether an MCP client with `scopes` may run `action`; the role is checked separately, as for everyone. */
export const mcpAllows = (scopes: string, action: Action): boolean => {
    const granted = new Set(scopes.split(" "));

    if (MCP_WRITE_ACTIONS.has(action)) {
        return granted.has("lanthari:write");
    }

    return MCP_READ_ACTIONS.has(action) && granted.has("lanthari:read");
};

/**
 * What an API key may do (`/api/v1`, `lunora/api/routes.ts`): with the `read` scope, read sites, runs and findings and take the CSV
 * of a run; with `run` also start a check. Every other action is refused to an API key, whatever role it was given.
 */
export const API_READ_ACTIONS: ReadonlySet<Action> = new Set<Action>(["findings.read", "runs.export", "runs.read", "sites.read"]);
export const API_RUN_ACTIONS: ReadonlySet<Action> = new Set<Action>(["runs.start"]);

/** Whether an API key with `scopes` (space-separated: `read`, `run`) may run `action`; the role is checked separately, as for everyone. */
export const apiAllows = (scopes: string, action: Action): boolean => {
    const granted = new Set(scopes.split(" "));

    if (API_RUN_ACTIONS.has(action)) {
        return granted.has("run");
    }

    return API_READ_ACTIONS.has(action) && granted.has("read");
};

/** A route of the HTTP API, for the OpenAPI document, the authz matrix and the test that every route is behind an action. */
export interface ApiRoute {
    action: Action;
    method: "GET" | "POST";
    path: string;
    scope: "read" | "run";
    summary: string;
}

export const API_ROUTES: readonly ApiRoute[] = [
    { action: "sites.read", method: "GET", path: "/api/v1/sites", scope: "read", summary: "The organisation's sites with the state of their last check." },
    { action: "runs.start", method: "POST", path: "/api/v1/sites/{id}/runs", scope: "run", summary: "Starts a check of a site; answers 202 with the run's id." },
    { action: "runs.read", method: "GET", path: "/api/v1/runs/{id}", scope: "read", summary: "A check's state, counts and the new findings by severity." },
    { action: "findings.read", method: "GET", path: "/api/v1/runs/{id}/findings", scope: "read", summary: "A check's findings as JSON, or as CSV with `Accept: text/csv`." },
];

/** Roles the claim holds, ignoring anything that is not one of ours. */
export const rolesOf = (value: string | undefined): Role[] =>
    (value?.split(",").map((role) => role.trim()) ?? []).filter((role): role is Role => (ROLES as ReadonlyArray<string>).includes(role));

export const can = (orgRole: string | undefined, action: Action): boolean => {
    // A client holds no action, even with another role written next to it: one role of an organisation, never a mix.
    if (isClientRole(orgRole)) {
        return false;
    }

    const allowed = new Set<Role>(PERMISSIONS[action]);

    return rolesOf(orgRole).some((role) => allowed.has(role));
};


/**
 * What each role may do with the organisation's members, as the team screen needs to know it to show or hide
 * controls. better-auth enforces the same rules on its server (`organizationRoles` in `lib/org-roles.ts`); the
 * test `tests/unit/team.test.ts` keeps this table equal to what those roles allow.
 */
export const TEAM_PERMISSIONS = {
    "invitation.cancel": MANAGE,
    "invitation.create": MANAGE,
    "member.delete": MANAGE,
    "member.update": MANAGE,
} as const satisfies Record<string, ReadonlyArray<Role>>;

export type TeamAction = keyof typeof TEAM_PERMISSIONS;

export const canTeam = (orgRole: string | undefined, action: TeamAction): boolean => {
    if (isClientRole(orgRole)) {
        return false;
    }

    const allowed = new Set<Role>(TEAM_PERMISSIONS[action]);

    return rolesOf(orgRole).some((role) => allowed.has(role));
};

/** The role names the screen offers, by what the viewer may hand out: only an owner may make an owner. */
export const ASSIGNABLE_ROLES: ReadonlyArray<Role> = ["admin", "member", "viewer"];

/**
 * What the viewer may do to one member's row. Mirrors better-auth's own checks (an admin may not touch an owner,
 * nobody but an owner makes one, and the last owner stays) so the screen offers only what the server will accept.
 */
export interface MemberRowRights {
    /** Change the role to one of {@link ASSIGNABLE_ROLES}. */
    changeRole: boolean;
    /** Remove the member from the organisation. */
    remove: boolean;
    /** Hand the ownership to this member (the viewer becomes an admin). */
    transfer: boolean;
}

export const memberRowRights = ({ isSelf, targetRole, viewerRole }: { isSelf: boolean; targetRole: string | undefined; viewerRole: string | undefined }): MemberRowRights => {
    const viewerIsOwner = rolesOf(viewerRole).includes("owner");
    const targetIsOwner = rolesOf(targetRole).includes("owner");
    const none = { changeRole: false, remove: false, transfer: false };

    if (isSelf || targetIsOwner) {
        return none;
    }

    // A client's role is not changed here (the server refuses it): a client is removed, and invited again with other sites.
    if (isClientRole(targetRole)) {
        return { ...none, remove: canTeam(viewerRole, "member.delete") };
    }

    return {
        changeRole: canTeam(viewerRole, "member.update"),
        remove: canTeam(viewerRole, "member.delete"),
        transfer: viewerIsOwner,
    };
};

/** Whether the viewer may leave: a sole owner may not, they hand over the ownership first. */
export const canLeave = ({ ownerCount, viewerRole }: { ownerCount: number; viewerRole: string | undefined }): boolean =>
    !rolesOf(viewerRole).includes("owner") || ownerCount > 1;

/**
 * The staff procedures behind `clients.manage` (plan 034), as `module.function`: they are not on the client's allow-list above and
 * every one asks the action first. `docs/authz-matrix.md` lists them and `tests/unit/authz.test.ts` checks each against its source.
 */
export const CLIENTS_MANAGE_PROCEDURES: ReadonlyArray<string> = [
    "client_records.create",
    "client_records.get",
    "client_records.list",
    "client_records.remove",
    "client_records.rename",
    "clients.addContact",
    "clients.cancelInvite",
    "clients.history",
    "clients.invite",
    "clients.overview",
    "clients.removeContact",
];
