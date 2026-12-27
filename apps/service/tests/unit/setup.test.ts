import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { assignments, setUp } from "../../scripts/setup";

const example = readFileSync(new URL("../../.dev.vars.example", import.meta.url), "utf8");

describe("local setup", () => {
    it("writes every key of the example, with fresh secrets", () => {
        const first = setUp(example, undefined);
        const second = setUp(example, undefined);
        const values = assignments(first.text);

        expect([...values.keys()]).toStrictEqual([...assignments(example).keys()]);
        expect(values.get("BETTER_AUTH_SECRET")).not.toContain("replace-with");
        expect(values.get("LUNORA_ADMIN_TOKEN")).toMatch(/^"[0-9a-f]{64}"$/);
        expect(values.get("LUNORA_RELAY_SECRET")).toMatch(/^"[0-9a-f]{64}"$/);
        expect(values.get("DATA_ENCRYPTION_KEY")).toMatch(/^"[\w+/]{43}="$/);
        expect(values.get("ENGINE_SECRET")).toMatch(/^"[0-9a-f]{64}"$/);
        // The engine refuses a shorter secret on a host others can reach (`MIN_SECRET_LENGTH` in `src/server/engine-auth.ts`).
        expect(values.get("ENGINE_SECRET")?.replaceAll('"', "").length).toBeGreaterThanOrEqual(32);
        expect(values.get("ENGINE_SECRET_PREVIOUS")).toBe('""');
        expect(assignments(second.text).get("DATA_ENCRYPTION_KEY")).not.toBe(values.get("DATA_ENCRYPTION_KEY"));
        expect(assignments(second.text).get("BETTER_AUTH_SECRET")).not.toBe(values.get("BETTER_AUTH_SECRET"));
        expect(values.get("WORKER_ENV")).toBe('"development"');
        // only set while rotating the key: present for the operator to find, never generated
        expect(values.has("DATA_ENCRYPTION_KEY_PREVIOUS")).toBe(true);
        expect(values.get("DATA_ENCRYPTION_KEY_PREVIOUS")).toBe('""');
    });

    it("adds only missing keys and never changes a value that is there", () => {
        const existing = 'BETTER_AUTH_SECRET="mine"\nENGINE_URL="http://127.0.0.1:9999"\n';
        const { added, text } = setUp(example, existing);

        expect(text.startsWith(existing)).toBe(true);
        expect(added).not.toContain("BETTER_AUTH_SECRET");
        expect(added).toContain("LUNORA_RELAY_SECRET");
        expect(assignments(text).get("ENGINE_URL")).toBe('"http://127.0.0.1:9999"');
    });

    it("changes nothing on a second run", () => {
        const { text } = setUp(example, undefined);

        expect(setUp(example, text)).toStrictEqual({ added: [], text });
    });

    it("skips comments, including commented-out keys", () => {
        expect([...assignments('# CREEM_API_KEY="x"\nA=1\n\n  B="2"').entries()]).toStrictEqual([
            ["A", "1"],
            ["B", '"2"'],
        ]);
    });
});
