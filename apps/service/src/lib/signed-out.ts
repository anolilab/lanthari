/**
 * The error codes of a refused call that mean the caller has no session: `UNAUTHORIZED` and `FORBIDDEN` from a procedure, `FORBIDDEN_SHARD` from
 * `authorizeShard` for an anonymous caller on any shard, and `UNAUTHENTICATED`. `TOKEN_EXPIRED` is not one: the client meets it by itself (it asks
 * for a new token and replays what was refused, and never hands it to `onError`), so a signed-in person must not be sent to the sign-in page for it.
 */
const SIGNED_OUT_CODES: ReadonlySet<string> = new Set(["FORBIDDEN", "FORBIDDEN_SHARD", "UNAUTHENTICATED", "UNAUTHORIZED"]);

export const isSignedOutError = (code: string | undefined): boolean => code !== undefined && SIGNED_OUT_CODES.has(code);
