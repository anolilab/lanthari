import { describe, expect, it } from "vitest";

import { callHttpEngine, EngineError } from "../../lunora/lib/engine";
import { ENGINE_SECRET } from "./harness";

const ENGINE_URL = process.env["ENGINE_URL"] ?? "http://127.0.0.1:8090";
const up = await fetch(`${ENGINE_URL}/health`, { signal: AbortSignal.timeout(2000) }).then((response) => response.ok).catch(() => false);

describe.skipIf(!up)("the real engine behind the port", () => {
    it("refuses an address that is not public, with a fixed code", async () => {
        await expect(callHttpEngine(fetch, ENGINE_URL, { locale: "de", origin: "http://127.0.0.1", pinned: [] }, ENGINE_SECRET)).rejects.toMatchObject({ code: "engine_refused" } satisfies Partial<EngineError>);
    });

    it("answers 401 to a request that is not signed, and to one signed with another secret", async () => {
        expect(ENGINE_SECRET, "no ENGINE_SECRET in .dev.vars: run `pnpm service:setup`, then restart the stack").toBeDefined();

        const body = JSON.stringify({ locale: "de", url: "https://example.com" });
        const headers = { "content-type": "application/json" };

        expect((await fetch(`${ENGINE_URL}/check`, { body, headers, method: "POST" })).status).toBe(401);
        await expect(callHttpEngine(fetch, ENGINE_URL, { locale: "de", origin: "https://example.com", pinned: [] }, "not-the-engines-secret")).rejects.toMatchObject({ code: "engine_unavailable" } satisfies Partial<EngineError>);
    });
});
