import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { planSecrets, WORKER_SECRETS } from "../../scripts/worker-secrets-plan";

const GIVEN = Object.fromEntries(WORKER_SECRETS.map((secret) => [secret.name, `value-of-${secret.name}`]));
const REQUIRED_ONLY = Object.fromEntries(WORKER_SECRETS.filter((secret) => secret.required).map((secret) => [secret.name, `value-of-${secret.name}`]));

describe("planSecrets", () => {
    it("sets every secret on a Worker that holds none", () => {
        const plan = planSecrets(GIVEN, new Set());

        expect(plan.missing).toStrictEqual([]);
        expect(Object.keys(plan.push).sort()).toStrictEqual(WORKER_SECRETS.map((secret) => secret.name).sort());
    });

    it("never touches a secret that cannot be redone once the Worker holds it, even with a different value", () => {
        const plan = planSecrets({ ...GIVEN, DATA_ENCRYPTION_KEY: "another" }, new Set(["DATA_ENCRYPTION_KEY", "BETTER_AUTH_SECRET"]));

        expect(plan.push).not.toHaveProperty("DATA_ENCRYPTION_KEY");
        expect(plan.push).not.toHaveProperty("BETTER_AUTH_SECRET");
        expect(plan.skipped).toContainEqual({ name: "DATA_ENCRYPTION_KEY", reason: "already-set" });
    });

    it("needs no value for a secret that cannot be redone once the Worker holds it", () => {
        const { DATA_ENCRYPTION_KEY: _removed, ...without } = GIVEN;

        expect(planSecrets(without, new Set(["DATA_ENCRYPTION_KEY"])).missing).toStrictEqual([]);
    });

    it("stops on a required name without a value, and treats an empty string like an unset name", () => {
        expect(planSecrets({ ...GIVEN, MAIL_FROM: "", TURNSTILE_SECRET: undefined }, new Set()).missing).toStrictEqual(["MAIL_FROM", "TURNSTILE_SECRET"]);
        expect(planSecrets({}, new Set()).missing).toStrictEqual(WORKER_SECRETS.filter((secret) => secret.required).map((secret) => secret.name));
    });

    it("leaves an optional name without a value alone instead of writing an empty string over a live one", () => {
        const plan = planSecrets(REQUIRED_ONLY, new Set(["ENGINE_SECRET"]));

        expect(plan.missing).toStrictEqual([]);
        expect(plan.push).not.toHaveProperty("ENGINE_SECRET");
        expect(Object.values(plan.push)).not.toContain("");
        expect(plan.skipped).toContainEqual({ name: "ENGINE_SECRET", reason: "no-value" });
    });

    it("updates a changeable secret from the environment whatever the Worker holds", () => {
        expect(planSecrets({ ...GIVEN, MAIL_FROM: "Lanthari <noreply@tm.lanthari.de>" }, new Set(["MAIL_FROM"])).push["MAIL_FROM"]).toBe("Lanthari <noreply@tm.lanthari.de>");
    });
});

describe("WORKER_SECRETS", () => {
    const doc = readFileSync(fileURLToPath(new URL("../../docs/deploy-env.md", import.meta.url)), "utf8");
    const rows = [...doc.matchAll(/^\| `([A-Z][A-Z0-9_]+)` \| (\w[\w-]*) \| ([^|]+) \|/gmu)].map((match) => ({ kind: match[2], name: match[1], need: match[3]?.trim() }));

    it("names only secrets of docs/deploy-env.md that are not development-only", () => {
        for (const secret of WORKER_SECRETS) {
            const own = rows.filter((row) => row.name === secret.name);

            expect(own.length, `${secret.name} has no row`).toBeGreaterThan(0);
            expect(own.every((row) => row.kind === "secret" && row.need !== "dev-only"), `${secret.name} is not a deployable secret`).toBe(true);
        }
    });

    it("is the list the deploy workflow passes to the secrets step, name for name", () => {
        const workflow = readFileSync(fileURLToPath(new URL("../../../../.github/workflows/deploy.yml", import.meta.url)), "utf8");
        const step = workflow.slice(workflow.indexOf('"name": "Worker secrets"'), workflow.indexOf("deploy:secrets"));
        const passed = [...step.matchAll(/"([A-Z][A-Z0-9_]+)": "\$\{\{ secrets\.\1 \}\}"/gu)].map((match) => match[1]).filter((name) => !name?.startsWith("CLOUDFLARE_"));

        expect([...passed].sort()).toStrictEqual(WORKER_SECRETS.map((secret) => secret.name).sort());
    });

    it("lists each name once", () => {
        expect(new Set(WORKER_SECRETS.map((secret) => secret.name)).size).toBe(WORKER_SECRETS.length);
    });

    it("never lists a secret the deployed Worker must not hold", () => {
        const names = WORKER_SECRETS.map((secret) => secret.name);

        for (const forbidden of ["WORKER_ENV", "PAYMENT_PROVIDER", "DEV_PAYMENT_SECRET", "ALERT_CHANNEL_TEST_ORIGIN", "LUNORA_MAIL_CAPTURE", "DATA_ENCRYPTION_KEY_PREVIOUS", "BROWSER_WS_ENDPOINT"]) {
            expect(names).not.toContain(forbidden);
        }
    });
});
