/** The public status page. It runs apart from this service, so it still answers when the service does not. */
export const SYSTEM_STATUS_URL = "https://status.lanthari.de/";

/** Where the status page's checker answers with what it last saw. Only the server asks it. */
const CHECKER_URL = "https://lanthari-status.lanthari.workers.dev/lanthari.json";

/** A visitor waits for nothing here, but the Worker should not either. */
const TIMEOUT_MS = 3000;

const STATES = ["down", "planned", "slow", "unknown", "works"] as const;

export type SystemState = (typeof STATES)[number];

/** The worst state of all parts, as the status page shows it. Whatever goes wrong on the way is "unknown", never "works". */
export const readSystemState = async (ask: typeof fetch = fetch): Promise<SystemState> => {
    try {
        const response = await ask(CHECKER_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        const body = (await response.json()) as { state?: unknown } | null;

        return STATES.find((state) => state === body?.state) ?? "unknown";
    } catch {
        return "unknown";
    }
};
