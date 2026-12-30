/**
 * Operator-visible failure lines: one structured JSON line at error level per failure, carrying a stable event name and
 * identifiers/codes only. Never pass an error's message: it can hold customer text, URLs or credentials. Use
 * `errorCodeOf` for the error's code or name instead.
 */
export type FailureLogger = (event: string, fields?: Record<string, unknown>) => void;

/** A field of an error object without casting it at every call site. */
export const errorField = (error: unknown, name: string): unknown =>
    typeof error === "object" && error !== null ? (error as Record<string, unknown>)[name] : undefined;

/** Adapts a `ctx.log.error` to the failure logger shape. */
export const failureLoggerOf = (log: { error: (event: string, fields: Record<string, unknown>) => void }): FailureLogger => (event, fields = {}) => {
    log.error(event, fields);
};

/** The stable code of an error (a `LunoraError` has one) or its name, never its message. */
export const errorCodeOf = (error: unknown): string => {
    if (typeof error === "object" && error !== null) {
        const { code, name } = error as { code?: unknown; name?: unknown };

        if (typeof code === "string" && code !== "") {
            return code;
        }

        if (typeof name === "string" && name !== "") {
            return name;
        }
    }

    return "unknown";
};

/** Writes one operator-visible failure line. `console.error` is the level Cloudflare's Worker issue notification watches. */
export const logFailure: FailureLogger = (event, fields = {}) => {
    // eslint-disable-next-line no-console -- the one operator failure sink for code without a ctx.log
    console.error(JSON.stringify({ event, ...fields }));
};

/** Whether a refusal is an ordinary caller-visible answer (not an unexpected failure worth an error line). */
export const isKnownRefusalCode = (code: unknown): boolean =>
    typeof code === "string" &&
    ["BAD_REQUEST", "CONFLICT", "FORBIDDEN", "NOT_FOUND", "PLAN_LIMIT", "RATE_LIMITED", "TOO_MANY_REQUESTS", "UNAUTHORIZED", "UNPROCESSABLE", "VALIDATION_ERROR"].includes(code);
