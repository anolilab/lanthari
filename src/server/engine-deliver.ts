/**
 * Sends one customer-configured alert (`POST /deliver`) on the service's behalf. The destination is an arbitrary address a customer
 * typed in, so this is the guarded path: https only, the default port, no IP literal, every address the name resolves to public, the
 * connection pinned to the checked address (`createGuardedLookup`, so no rebinding window), no redirect followed, a short timeout
 * and a capped read of the answer, which is never returned.
 *
 * The body goes out byte for byte: the customer verifies an HMAC over it. Only a few headers pass, so a caller cannot make the
 * engine send arbitrary ones (`Host`, `Authorization`, `Cookie`).
 */
import { createHostGuard } from "@/lib/public-url/guard";
import { checkUrl } from "@/lib/public-url/url";
import type { Resolver, Transport } from "@/lib/site-check/fetch.server";
import { createGuardedLookup, createNodeTransport, readBody } from "@/lib/site-check/fetch.server";

const TIMEOUT_MS = 5000;
/** How much of the answer is read before the connection is dropped. The text is never used. */
const ANSWER_CAP_BYTES = 4096;
/** What one alert may weigh: findings are capped upstream, so a body above this is not one of ours. */
const MAX_BODY_CHARS = 128 * 1024;
const MAX_HEADER_VALUE = 512;
/** The only request headers a delivery carries. */
const ALLOWED_HEADERS: ReadonlySet<string> = new Set(["content-type", "x-lanthari-delivery", "x-lanthari-event", "x-lanthari-signature"]);
const USER_AGENT = "AnolilabAlerts/1.0";

const IPV4_LITERAL = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const LINE_BREAK = /[\r\n]/;

interface DeliverInput {
    body: string;
    headers: Record<string, string>;
    url: string;
}

/** `status` 0 means no answer was read; `reason` then says why. */
interface DeliverResult {
    reason?: "blocked" | "error" | "timeout";
    status: number;
}

interface DeliverOptions {
    resolve?: Resolver | undefined;
    /** Only a test shortens it; the engine always uses `TIMEOUT_MS`. */
    timeoutMs?: number | undefined;
    transport?: Transport | undefined;
}

/** What a delivery request body may hold: only the keys read, each of them unchecked. */
interface Raw {
    body?: unknown;
    headers?: unknown;
    url?: unknown;
}

/** Header names to their (unchecked) values. */
interface Bag {
    [name: string]: unknown;
}

const isObject = (value: unknown): value is Bag => typeof value === "object" && value !== null && !Array.isArray(value);

/** The delivery a request body describes, or undefined when it does not have its shape. */
const parseDeliverInput = (value: unknown): DeliverInput | undefined => {
    if (!isObject(value)) {
        return undefined;
    }

    const { body, headers, url } = value as Raw;

    if (typeof url !== "string" || typeof body !== "string" || body.length > MAX_BODY_CHARS || !isObject(headers)) {
        return undefined;
    }

    const entries = Object.entries(headers);
    const isAllowed = ([name, text]: [string, unknown]): boolean =>
        typeof text === "string" && text.length <= MAX_HEADER_VALUE && ALLOWED_HEADERS.has(name.toLowerCase()) && !LINE_BREAK.test(text);

    if (entries.length > ALLOWED_HEADERS.size || entries.some((entry) => !isAllowed(entry))) {
        return undefined;
    }

    return { body, headers: Object.fromEntries(entries.map(([name, text]) => [name.toLowerCase(), String(text)])), url };
};

/** Whether the address may be delivered to at all, before any DNS: https, the default port, a name and not an address. */
const deliverableUrl = (input: string): URL | undefined => {
    const checked = checkUrl(input);

    if ("error" in checked || checked.url.protocol !== "https:") {
        return undefined;
    }

    const { hostname } = checked.url;

    return IPV4_LITERAL.test(hostname) || hostname.startsWith("[") || hostname.includes(":") ? undefined : checked.url;
};

/** The one request. It never throws: every outcome is a status or a reason. */
const deliver = async (input: DeliverInput, { resolve, timeoutMs = TIMEOUT_MS, transport }: DeliverOptions = {}): Promise<DeliverResult> => {
    const url = deliverableUrl(input.url);

    if (url === undefined) {
        return { reason: "blocked", status: 0 };
    }

    const signal = AbortSignal.timeout(timeoutMs);

    try {
        // The guard resolves the name once; the connection is made through its own lookup, which checks the answer again.
        if (!(await createHostGuard(resolve)(url.hostname))) {
            return { reason: "blocked", status: 0 };
        }

        const send = transport ?? createNodeTransport(createGuardedLookup(resolve));
        const response = await Promise.race([
            send({ body: input.body, headers: { ...input.headers, "user-agent": USER_AGENT }, method: "POST", signal, url }),
            new Promise<never>((_resolve, reject) => {
                signal.addEventListener("abort", () => {
                    reject(new Error("the delivery timed out"));
                });
            }),
        ]);

        // The answer is read only so the connection ends cleanly, and only up to the cap.
        try {
            await readBody(response.body, {}, ANSWER_CAP_BYTES, signal);
        } catch {
            // The status is what counts; an answer that breaks off changes nothing.
        }

        return { status: response.status };
    } catch (error) {
        if (signal.aborted) {
            return { reason: "timeout", status: 0 };
        }

        const code = error instanceof Error && "code" in error ? String(error.code) : "";

        return { reason: code === "ERR_SITE_CHECK_BLOCKED" ? "blocked" : "error", status: 0 };
    }
};

export type { DeliverInput, DeliverOptions, DeliverResult };
export { ALLOWED_HEADERS, ANSWER_CAP_BYTES, deliver, deliverableUrl, MAX_BODY_CHARS, parseDeliverInput, TIMEOUT_MS };
