/** Share-link tokens: `base64url(JSON{o,r,e}).hmac`. Pure, so the Worker route and the tests read them the same way. */
import { sign, verify } from "./signing.js";

export const SHARE_PURPOSE = "report-share";

const toBase64Url = (text: string): string => btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const fromBase64Url = (text: string): string => atob(text.replaceAll("-", "+").replaceAll("_", "/"));

export const makeToken = async (secret: string, organizationId: string, runId: string, expiresAt: number): Promise<string> => {
    const payload = toBase64Url(JSON.stringify({ e: expiresAt, o: organizationId, r: runId }));

    return `${payload}.${await sign(secret, SHARE_PURPOSE, payload)}`;
};

/** The organisation and run a valid, unexpired token names; undefined for anything else. */
export const readToken = async (secret: string, token: string, now: number): Promise<{ organizationId: string; runId: string } | undefined> => {
    const [payload, signature, extra] = token.split(".");

    if (!payload || !signature || extra !== undefined || secret === "" || !(await verify(secret, signature, SHARE_PURPOSE, payload))) {
        return undefined;
    }

    try {
        const claims = JSON.parse(fromBase64Url(payload)) as { e?: unknown; o?: unknown; r?: unknown };

        return typeof claims.e === "number" && claims.e >= now && typeof claims.o === "string" && typeof claims.r === "string" ? { organizationId: claims.o, runId: claims.r } : undefined;
    } catch {
        return undefined;
    }
};

/** The user id of the identity a share link resolves to. Nothing else in the app has an id with this prefix. */
export const SHARE_USER_PREFIX = "share:";

export const isShareUser = (userId: string | null | undefined): boolean => typeof userId === "string" && userId.startsWith(SHARE_USER_PREFIX);

/**
 * The token in the path of a picture of a shared report (`/shared-report/<token>/shots/<id>`): an image in a page cannot send a header, so the link
 * carries the token as the report's own link does. Only that path takes one, and the identity is the same pseudo user that may read one run.
 */
const SHOT_PATH = /^\/shared-report\/([^/]+)\/shots\/[0-9a-f]{32}$/;

const shotTokenOf = (request: Request): string | undefined => SHOT_PATH.exec(new URL(request.url).pathname)?.[1];

/**
 * The identity behind a valid, unexpired share token sent as `x-share-token`: a pseudo user with no role in any
 * matrix, inside one organisation's shard, who may read exactly one run through `runs.sharedReport`.
 */
export const shareIdentity = async (secret: string, request: Request, now: number): Promise<{ activeOrganizationId: string; orgRole: string; userId: string } | undefined> => {
    // On a picture's path the token in the path is the whole authorisation; a header there is not read, so it cannot name another run.
    const token = shotTokenOf(request) ?? request.headers.get("x-share-token");
    const claims = token ? await readToken(secret, token, now) : undefined;

    return claims ? { activeOrganizationId: claims.organizationId, orgRole: "share", userId: `${SHARE_USER_PREFIX}${claims.runId}` } : undefined;
};
