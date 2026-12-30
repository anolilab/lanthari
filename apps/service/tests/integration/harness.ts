/**
 * Integration harness against the running dev server (`pnpm exec vite`, default http://localhost:5173).
 *
 * Real better-auth sessions over HTTP, real shard routing, real `authorizeShard`. Local only: a test user's
 * email is marked verified directly in the dev D1 file and member rows are inserted with `sqlite3`, because
 * the verification mail goes to Studio and an invitation would need a second session. Never point it at a
 * deployed worker.
 */
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { devVar, engineSecret } from "../../scripts/dev-vars";

export const BASE = process.env["LANTHARI_URL"] ?? "http://localhost:5173";

/**
 * The site the live run tests let the real engine check: one its owner controls, never someone else's. Opt in: unset, those
 * tests skip; `pnpm service:test:e2e` sets it.
 */
export const LIVE_TARGET = process.env["ENGINE_LIVE_TARGET"] ?? "";

const ENGINE_URL = process.env["ENGINE_URL"] ?? "http://127.0.0.1:8090";

/** What the service signs its engine requests with (`.dev.vars`): a test that calls the engine itself passes it to `callHttpEngine`, as the service does. */
export const ENGINE_SECRET = engineSecret();

/** The dev server and the engine both answer. */
export const stackUp = async (): Promise<boolean> => (await serverUp()) && (await answers(`${ENGINE_URL}/health`));
const PASSWORD = "Test-Passw0rd-1!";

const d1File = (): string => {
    const dir = join(process.cwd(), ".wrangler/state/v3/d1/miniflare-D1DatabaseObject");
    const file = readdirSync(dir).find((name) => name.endsWith(".sqlite") && name !== "metadata.sqlite");

    if (!file) {
        throw new Error("no local D1 database; start the dev server once");
    }

    return join(dir, file);
};

const sql = (statement: string): string => execFileSync("sqlite3", [d1File(), statement], { encoding: "utf8" }).trim();

const headers = { "content-type": "application/json", origin: BASE };

export interface Session {
    cookie: string;
    organizationId?: string;
    userId: string;
}

const cookieOf = (response: Response): string => response.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");

let warnedOrigin = false;

/** The scheduler delivers every scheduled job (erasure, referral codes, trials) to `LUNORA_ORIGIN_URL`; on another server those jobs never run here. */
const warnOtherOrigin = (): void => {
    const origin = devVar("LUNORA_ORIGIN_URL");

    if (warnedOrigin || origin === undefined || new URL(origin).origin === new URL(BASE).origin) {
        return;
    }

    warnedOrigin = true;
    console.warn(`The tests run against ${BASE}, but .dev.vars sends scheduled jobs to ${origin}: tests that wait for one fail. Point LUNORA_ORIGIN_URL (and APP_BASE_URL, BETTER_AUTH_URL) at the server under test.`);
};

/** The probe's attempts. A busy dev server can miss one deadline, and a file that takes that for "no server" skips every test it has. */
const PROBE_ATTEMPTS = 5;

/** Whether every address of the server refused the connection: nothing listens there. A busy server times out on one of them instead. */
const isRefused = (error: unknown): boolean => {
    const cause = (error as { cause?: { code?: unknown; errors?: { code?: unknown }[] } }).cause;

    return (cause?.errors ?? [cause]).every((entry) => entry?.code === "ECONNREFUSED");
};

/** Whether `url` answers below 500. Asks again unless the connection was refused, which is a server that is not running. */
const answers = async (url: string): Promise<boolean> => {
    for (let attempt = 0; attempt < PROBE_ATTEMPTS; attempt += 1) {
        try {
            // eslint-disable-next-line no-await-in-loop -- one attempt after the other
            return (await fetch(url, { signal: AbortSignal.timeout(3000) })).status < 500;
        } catch (error) {
            if (isRefused(error)) {
                return false;
            }
        }

        // eslint-disable-next-line no-await-in-loop -- a pause before the next attempt
        await sleep(1000);
    }

    return false;
};

export const serverUp = async (): Promise<boolean> => {
    const up = await answers(`${BASE}/api/auth/ok`);

    if (up) {
        warnOtherOrigin();
    }

    return up;
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** better-auth rate-limits sign-in and sign-up per address; wait out a 429 instead of failing. */
const post = async (path: string, body: unknown): Promise<Response> => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const response = await fetch(`${BASE}/api/auth${path}`, { body: JSON.stringify(body), headers, method: "POST" });

        if (response.status !== 429) {
            return response;
        }

        await sleep((Number(response.headers.get("x-retry-after")) || 10) * 1000 + 500);
    }

    throw new Error(`still rate-limited on ${path}`);
};

/** Sign in as a verified user, signing up first when the user does not exist yet. */
export const signIn = async (email: string, name: string): Promise<Session> => {
    let response = await post("/sign-in/email", { email, password: PASSWORD });

    if (!response.ok) {
        await post("/sign-up/email", { email, name, password: PASSWORD });
        sql(`update user set emailVerified=1 where email='${email}'`);
        response = await post("/sign-in/email", { email, password: PASSWORD });
    }

    if (!response.ok) {
        throw new Error(`sign-in failed for ${email}: ${response.status} ${await response.text()}`);
    }

    const body = (await response.json()) as { user: { id: string } };

    return { cookie: cookieOf(response), userId: body.user.id };
};

const auth = async (session: Session, path: string, body: unknown): Promise<unknown> => {
    const response = await fetch(`${BASE}/api/auth${path}`, { body: JSON.stringify(body), headers: { ...headers, cookie: session.cookie }, method: "POST" });
    const refreshed = cookieOf(response);

    if (refreshed !== "") {
        session.cookie = refreshed;
    }

    return response.json();
};

/** Deletes every organisation the user belongs to: one person may own only a few (`organizationLimit`), and tests make fresh ones. */
export const clearOrganizations = async (owner: Session): Promise<void> => {
    const response = await fetch(`${BASE}/api/auth/organization/list`, { headers: { cookie: owner.cookie } });
    const organizations = (await response.json()) as { id: string }[];

    for (const organization of Array.isArray(organizations) ? organizations : []) {
        await auth(owner, "/organization/delete", { organizationId: organization.id });
    }
};

let trialAdmin: Session | undefined;

/**
 * Ends the organisation's Pro trial, so a test of the Free plan starts on Free. A new organisation is on a 14-day trial
 * (`lunora/trials.ts`); the platform admin ends it, and the shard is waited for, because it learns it through a job.
 */
const endTrial = async (owner: Session, organizationId: string): Promise<void> => {
    trialAdmin ??= await signIn("it-harness-admin@example.com", "Harness Admin");
    makePlatformAdmin(trialAdmin);

    // One admin ends the trials of the whole suite and may do so 20 times a minute, so a refusal for that is waited out. A person's second
    // organisation has no trial, which is as good as an ended one.
    for (let attempt = 0; ; attempt += 1) {
        const ended = await rpc(trialAdmin, "trials:adminEnd", { organizationId });

        if (ended.ok || ended.code === "NOT_FOUND") {
            break;
        }

        if (ended.code !== "TOO_MANY_REQUESTS" || attempt === 10) {
            throw new Error(`the trial of ${organizationId} could not be ended: ${String(ended.code)} ${String(ended.message)}`);
        }

        await sleep(3000);
    }

    for (let attempt = 0; attempt < 40; attempt += 1) {
        const listed = await rpc<{ trialEndsAt?: number }>(owner, "sites:list", {}, organizationId);

        if (listed.ok && listed.value?.trialEndsAt === undefined) {
            return;
        }

        await sleep(250);
    }

    throw new Error(`the trial of ${organizationId} did not end`);
};

/** What the server asks of every new organisation: the confirmation that it is made for a business (§ 14 BGB) and the company name. */
export const BUSINESS = { businessConfirmed: true, companyName: "Testfirma GmbH" } as const;

/**
 * The owner creates an organisation (unique slug per call) and makes it active. The organisation starts on Free: its trial is
 * ended at once, unless the test is about the trial (`trial: true`).
 */
export const createOrganization = async (owner: Session, name: string, options: { trial?: boolean } = {}): Promise<string> => {
    await clearOrganizations(owner);

    const slug = `${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;
    const created = (await auth(owner, "/organization/create", { metadata: BUSINESS, name, slug })) as { id: string };

    await setActive(owner, created.id);

    if (options.trial !== true) {
        await endTrial(owner, created.id);
    }

    return created.id;
};

export const setActive = async (session: Session, organizationId: string): Promise<void> => {
    await auth(session, "/organization/set-active", { organizationId });
    session.organizationId = organizationId;
};

/** Gives a user a role in an organisation without the invitation round trip. */
export const addMember = async (organizationId: string, session: Session, role: string): Promise<void> => {
    sql(`insert into member (id, organizationId, userId, role, createdAt) values ('m-${organizationId}-${session.userId}','${organizationId}','${session.userId}','${role}', strftime('%s','now')*1000)`);
    await setActive(session, organizationId);
};

export const removeMember = (organizationId: string, session: Session): void => {
    sql(`delete from member where organizationId='${organizationId}' and userId='${session.userId}'`);
};

export interface RpcResult<T = unknown> {
    code?: string;
    message?: string;
    ok: boolean;
    value?: T;
}

export const rpc = async <T = unknown>(session: Session | null, functionPath: string, args: Record<string, unknown>, shardKey?: string): Promise<RpcResult<T>> => {
    const response = await fetch(`${BASE}/_lunora/rpc`, {
        body: JSON.stringify({ args, functionPath, ...(shardKey === undefined ? {} : { shardKey }) }),
        headers: { ...headers, ...(session ? { cookie: session.cookie } : {}) },
        method: "POST",
    });
    const body = (await response.json()) as { error?: { code: string; message: string }; result?: T };

    return body.error ? { code: body.error.code, message: body.error.message, ok: false } : { ok: true, value: body.result as T };
};

/** Moves an OAuth client's last change `days` into the past, as if it had sat unused since. */
export const backdateClient = (clientId: string, days: number): void => {
    sql(`UPDATE oauthClient SET updatedAt = ${String(Date.now() - days * 86_400_000)} WHERE clientId = '${clientId.replaceAll("'", "")}'`);
};

/** Ends the half minute in which a used refresh token still gets the answer of its first use, for every token of a client. */
export const endRefreshReplay = (clientId: string): void => {
    sql(`UPDATE oauthRefreshToken SET rotationReplayExpiresAt = ${String(Date.now() - 1000)} WHERE rotationReplayExpiresAt IS NOT NULL AND clientId = '${clientId.replaceAll("'", "")}'`);
};

/** Whether an OAuth client is still registered. */
export const clientExists = (clientId: string): boolean => sql(`SELECT count(*) FROM oauthClient WHERE clientId = '${clientId.replaceAll("'", "")}'`) === "1";

/** Makes a user a platform admin (better-auth's `admin()` role), which the admin screen and impersonation need. */
export const makePlatformAdmin = (session: Session): void => {
    sql(`update user set role='admin' where id='${session.userId}'`);
};

/** Registers an MCP client as one does: no session. The provider limits registration per address, so a 429 is waited out. */
export const registerMcpClient = async (redirectUri: string, extra: Record<string, unknown> = {}): Promise<{ body: Record<string, unknown>; status: number }> => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
        const response = await fetch(`${BASE}/api/auth/oauth2/register`, {
            body: JSON.stringify({ client_name: "Test Agent", grant_types: ["authorization_code", "refresh_token"], redirect_uris: [redirectUri], response_types: ["code"], token_endpoint_auth_method: "none", ...extra }),
            headers: { "content-type": "application/json" },
            method: "POST",
        });

        if (response.status !== 429) {
            return { body: (await response.json()) as Record<string, unknown>, status: response.status };
        }

        await sleep((Number(response.headers.get("x-retry-after")) || 15) * 1000 + 500);
    }

    throw new Error("still rate-limited on client registration");
};
