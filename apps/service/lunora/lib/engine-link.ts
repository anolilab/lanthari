/**
 * How a call reaches the engine: `fetch` and the base address to build the request from. Every caller of the engine (`runs.ts`, `http.ts`,
 * `site-logins.ts`, `alert-channels.ts`) takes both from here, so they cannot disagree.
 *
 * - In development the engine is a server on this machine at `ENGINE_URL`, called with the action's own `fetch`, as before.
 * - Deployed, the engine is the durable-object-scheduled Container of `lunora/containers.ts` (`engineDurable`), on one of two instances chosen by the kind of call (`EngineKind`): the anonymous free check on `free`, every other
 *   call on `runs`, so a burst of free checks cannot starve a paying run. Its `fetch` goes to the container through the Durable Object binding
 *   and the base address is a made-up `https://` one: it is never resolved (only the path is used), and it is what keeps the login step working,
 *   because `isLoginLinkAllowed` lets a password travel to an `https:` address only and the binding is a private link.
 * - Deployed with no binding, `ENGINE_URL` is used as before (an engine somebody hosts); with neither, the engine is unconfigured.
 *
 * Signing is not done here: `callHttpEngine` and the others sign every request with `ENGINE_SECRET`, whichever `fetch` carries it.
 */
import type { ContainerHandle } from "@lunora/container";
import { getContainer } from "@lunora/container";

import type { Fetch } from "./engine.js";
import { readEnv } from "./env.js";
import { DO_JURISDICTION } from "./jurisdiction.js";

/** The `lunora/containers.ts` export of the durable-object-scheduled engine, and the Durable Object binding codegen derives from its name. */
const CONTAINER_EXPORT = "engineDurable";
const CONTAINER_BINDING = "CONTAINER_ENGINE_DURABLE";

/**
 * What a call is for, which decides the instance it runs on: `free` is the anonymous free check (`/api/check`), whose burst of visitors must not hold up the paying runs;
 * `runs` is everything else (the service's runs, the accessibility batches, the login test, alert delivery). The same name in the same jurisdiction is the same Durable Object,
 * so each kind has one container of its own, and all calls of a kind share it.
 */
export type EngineKind = "free" | "runs";

/** The instance names, one per kind. Both are named instances of the one container class; the Worker addresses only these two. */
export const ENGINE_INSTANCES: Record<EngineKind, string> = { free: "free", runs: "runs" };

/** The instance of a call. Only the exact free kind gets `free`: an unknown or missing kind (a caller written without one, a value cast in) is `runs`, never the free instance. */
export const engineInstanceOf = (kind: unknown): string => (kind === "free" ? ENGINE_INSTANCES.free : ENGINE_INSTANCES.runs);

/** The base address of calls through the binding. Never resolved: only the path of a request is sent on. */
export const ENGINE_CONTAINER_URL = "https://engine.internal";

export interface EngineLink {
    fetch: Fetch;
    /** `undefined` is an unconfigured engine: `callHttpEngine` answers it with `engine_unconfigured`. */
    url: string | undefined;
}

/** What the choice needs, so a test can describe the Worker without one. */
export const engineLinkOf = ({ container, fetch, isDevelopment, url }: { container: Pick<ContainerHandle, "fetch"> | undefined; fetch: Fetch; isDevelopment: boolean; url: string | undefined }): EngineLink => {
    // Development never starts a container: the engine is the one on this machine, or none.
    if (isDevelopment || container === undefined) {
        return { fetch, url };
    }

    return {
        fetch: async (input, init) => {
            const { pathname, search } = new URL(input);

            // A path, not a URL: only a path is retried through a cold start (`@lunora/container`).
            return container.fetch(`${pathname}${search}`, init);
        },
        url: ENGINE_CONTAINER_URL,
    };
};

const isNamespace = (value: unknown): boolean => typeof value === "object" && value !== null && typeof (value as { idFromName?: unknown }).idFromName === "function" && typeof (value as { get?: unknown }).get === "function";

/** The Worker's bindings: the harness's `ctx.env` when it holds the engine's, else `cloudflare:workers` (which does not exist in Node). */
const bindingsOf = async (ctx: { env?: Record<string, unknown> | undefined }): Promise<Record<string, unknown> | undefined> => {
    if (isNamespace(ctx.env?.[CONTAINER_BINDING])) {
        return ctx.env;
    }

    try {
        const { env } = await import("cloudflare:workers");

        return env as unknown as Record<string, unknown>;
    } catch {
        return undefined;
    }
};

/** How long a wake-up request may wait for the container: a cold start is seconds, and nothing reads the answer. */
const WARM_TIMEOUT_MS = 60_000;

/**
 * Asks the container to start, for a check that is about to need it: a request to `/health` (the engine answers it without a signature), which
 * the container's ready check holds back until the engine listens. Fire and forget: the caller never waits for it, and a failure is dropped, since the
 * check that follows asks again and reports the real error. It does nothing without a container behind the link, which is development, an engine
 * somebody hosts (`ENGINE_URL`), and a Worker without `ENGINE_SECRET`.
 */
export const warmEngineLink = (link: EngineLink & { secret: string | undefined }): void => {
    if (link.secret === undefined || link.url !== ENGINE_CONTAINER_URL) {
        return;
    }

    link
        .fetch(`${ENGINE_CONTAINER_URL}/health`, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(WARM_TIMEOUT_MS) })
        .then((response) => response.body?.cancel())
        .catch(() => undefined);
};

/** The engine's link for a kind of call, and `ENGINE_SECRET` to sign with: read together, since a call needs both. The kind is required: it is the only place that picks the instance. */
export const readEngineLink = async (ctx: { env?: Record<string, unknown> | undefined; fetch: Fetch }, kind: EngineKind): Promise<EngineLink & { secret: string | undefined }> => {
    const isDevelopment = import.meta.env.DEV;
    const [url, secret, bindings] = await Promise.all([readEnv(ctx, "ENGINE_URL"), readEnv(ctx, "ENGINE_SECRET"), isDevelopment ? undefined : bindingsOf(ctx)]);
    // The Container does not start without `ENGINE_SECRET` (a declared secret that is missing fails the start): without it the engine is as good as unconfigured.
    const instance = engineInstanceOf(kind);
    const container = bindings !== undefined && secret !== undefined && isNamespace(bindings[CONTAINER_BINDING]) ? getContainer(bindings, CONTAINER_EXPORT, instance, { jurisdiction: DO_JURISDICTION }) : undefined;

    return { ...engineLinkOf({ container, fetch: ctx.fetch, isDevelopment, url }), secret };
};

/** `warmEngineLink` for a caller that has not read the link (a mutation): the link is read in the background too, so the caller waits for nothing. */
export const warmEngine = (ctx: { env?: Record<string, unknown> | undefined; fetch?: Fetch | undefined }, kind: EngineKind): void => {
    readEngineLink({ env: ctx.env, fetch: ctx.fetch ?? ((input, init) => fetch(input, init)) }, kind)
        .then(warmEngineLink)
        .catch(() => undefined);
};
