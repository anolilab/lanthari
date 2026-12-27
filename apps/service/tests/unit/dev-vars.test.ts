import { afterEach, describe, expect, it, vi } from "vitest";

import { devVar, engineSecret } from "../../scripts/dev-vars";

describe(engineSecret, () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("takes ENGINE_SECRET from the environment before .dev.vars, as ENGINE_URL is", () => {
        vi.stubEnv("ENGINE_SECRET", "from-the-environment");

        expect(engineSecret()).toBe("from-the-environment");
    });

    it("counts an empty ENGINE_SECRET in the environment as unset", () => {
        vi.stubEnv("ENGINE_SECRET", "");

        expect(engineSecret()).toBe(devVar("ENGINE_SECRET"));
    });
});
