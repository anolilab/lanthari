/**
 * Which Worker secrets the deploy workflow sets, and what it does with each one. The values come from the GitHub environment
 * `production`; this module decides, from the names the Worker already holds, which of them go out. It reads and prints no value.
 *
 * - `once`: a value that cannot be redone. A second `DATA_ENCRYPTION_KEY` makes every stored secret unreadable and a second
 *   `BETTER_AUTH_SECRET` signs everyone out, so these are set only while the Worker lacks them. Changing one is a by-hand
 *   `wrangler secret put`, on purpose.
 * - `always`: a value that can change between deploys (an origin, a sender, a key someone rotated). The GitHub value wins.
 *
 * A required name with no value stops the run; an optional one with no value is left alone, so a deploy without the engine or
 * billing configured never writes an empty string over a live value. Only names of `docs/deploy-env.md` that are secrets and
 * not development-only may appear here (`tests/unit/worker-secrets-plan.test.ts` checks it).
 */
export interface WorkerSecret {
    readonly mode: "always" | "once";
    readonly name: string;
    readonly required: boolean;
}

export const WORKER_SECRETS: readonly WorkerSecret[] = [
    { mode: "once", name: "BETTER_AUTH_SECRET", required: true },
    { mode: "once", name: "DATA_ENCRYPTION_KEY", required: true },
    { mode: "once", name: "LUNORA_ADMIN_TOKEN", required: true },
    { mode: "once", name: "LUNORA_RELAY_SECRET", required: true },
    { mode: "always", name: "BETTER_AUTH_URL", required: true },
    { mode: "always", name: "LUNORA_ORIGIN_URL", required: true },
    { mode: "always", name: "MAIL_FROM", required: true },
    { mode: "always", name: "TURNSTILE_SECRET", required: true },
    { mode: "always", name: "ENGINE_SECRET", required: false },
    { mode: "always", name: "ENGINE_URL", required: false },
    { mode: "always", name: "CREEM_API_KEY", required: false },
    { mode: "always", name: "CREEM_WEBHOOK_SECRET", required: false },
];

export interface SecretsPlan {
    /** Required names that have no value: the run stops, naming them. */
    readonly missing: string[];
    /** Names that go out in this run, with their values. */
    readonly push: Record<string, string>;
    /** Names left as they are on the Worker, and why. */
    readonly skipped: { readonly name: string; readonly reason: "already-set" | "no-value" }[];
}

/** `values` is the environment of the step, `existing` the names the Worker holds now. */
export const planSecrets = (values: Readonly<Record<string, string | undefined>>, existing: ReadonlySet<string>, secrets: readonly WorkerSecret[] = WORKER_SECRETS): SecretsPlan => {
    const missing: string[] = [];
    const push: Record<string, string> = {};
    const skipped: SecretsPlan["skipped"][number][] = [];

    for (const secret of secrets) {
        const value = values[secret.name] ?? "";

        if (secret.mode === "once" && existing.has(secret.name)) {
            skipped.push({ name: secret.name, reason: "already-set" });
        } else if (value === "") {
            if (secret.required) {
                missing.push(secret.name);
            } else {
                skipped.push({ name: secret.name, reason: "no-value" });
            }
        } else {
            push[secret.name] = value;
        }
    }

    return { missing, push, skipped };
};
