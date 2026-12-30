import { describe, expect, it } from "vitest";

import { createOrganization, rpc, serverUp, signIn } from "./harness";

/* A list of websites through the real dev worker. The hosts are names under our own domain that do not exist, so no one else's site is asked. */

const up = await serverUp();

describe.skipIf(!up)("many websites at once (real dev worker)", () => {
    it("are added together, looked at together, and take turns for their first checks", async () => {
        const owner = await signIn("it-many-owner@example.com", "Many Owner");
        const organizationId = await createOrganization(owner, "Many Agentur");
        const open = async () => (await rpc<{ host: string; siteId: string }[]>(owner, "sites:openProofs", {}, organizationId)).value ?? [];

        expect(await rpc(owner, "dev:seedDemo", { plan: "agency", sites: [] }, organizationId)).toMatchObject({ ok: true });
        expect(
            await rpc(owner, "sites:createMany", { cadence: "monthly", language: "de", sites: ["eins", "zwei", "drei"].map((name) => ({ address: `${name}.lanthari.de`, client: "Meier GmbH" })) }, organizationId),
        ).toMatchObject({ ok: true, value: { created: 3 } });
        expect(await open()).toHaveLength(3);

        // Two people look in the same moment: each website is looked at once, and the one that comes late is no error.
        const looks = await Promise.all([rpc<{ looked: number }>(owner, "verification:checkOpen", {}, organizationId), rpc<{ looked: number }>(owner, "verification:checkOpen", {}, organizationId)]);

        expect(looks.map(({ ok }) => ok)).toEqual([true, true]);
        expect(looks.reduce((sum, { value }) => sum + (value?.looked ?? 0), 0)).toBe(3);

        for (const { siteId } of await open()) {
            expect(await rpc(owner, "dev:skipVerification", { siteId }, organizationId)).toMatchObject({ ok: true });
        }

        const sites = (await rpc<{ sites: { site: { firstCheckAt: number } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites ?? [];
        const starts = sites.map(({ site }) => site.firstCheckAt).sort((a, b) => a - b);

        expect(starts).toHaveLength(3);
        expect(starts.slice(1).map((at, index) => at - (starts[index] as number))).toEqual([180_000, 180_000]);
    }, 60_000);
});
