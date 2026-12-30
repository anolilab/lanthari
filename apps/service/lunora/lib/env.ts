/**
 * Reads a Worker variable or secret. `ctx.env` is what the in-memory test harness injects; on the Worker the same
 * bindings come from `cloudflare:workers` (the one canonical source, as `lunora/mail` reads them), which does not
 * exist in Node, hence the dynamic import.
 */
export const readEnv = async (ctx: { env?: Record<string, unknown> | undefined }, name: string): Promise<string | undefined> => {
    const fromCtx = ctx.env?.[name];

    if (typeof fromCtx === "string" && fromCtx !== "") {
        return fromCtx;
    }

    try {
        const { env } = await import("cloudflare:workers");
        const value = (env as unknown as Record<string, unknown>)[name];

        return typeof value === "string" && value !== "" ? value : undefined;
    } catch {
        return undefined;
    }
};

/**
 * Reads a Worker binding (an object rather than a string), from `ctx.env` when the test harness supplies it and
 * otherwise from `cloudflare:workers`. Undefined when the binding is missing or the runtime module cannot be imported.
 */
export const readBinding = async <T>(ctx: { env?: Record<string, unknown> | undefined }, name: string): Promise<T | undefined> => {
    const fromCtx = ctx.env?.[name];

    if (typeof fromCtx === "object" && fromCtx !== null) {
        return fromCtx as T;
    }

    try {
        const { env } = await import("cloudflare:workers");
        const value = (env as unknown as Record<string, unknown>)[name];

        return typeof value === "object" && value !== null ? (value as T) : undefined;
    } catch {
        return undefined;
    }
};

/** The app's own address, without a trailing slash: the base of every link a mail or an export carries. */
export const appBaseUrl = async (ctx: { env?: Record<string, unknown> | undefined }): Promise<string> => ((await readEnv(ctx, "APP_BASE_URL")) ?? "http://localhost:5173").replace(/\/$/, "");
