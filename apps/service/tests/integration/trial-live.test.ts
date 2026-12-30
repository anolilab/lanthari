import { describe, expect, it } from "vitest";

import { BASE, createOrganization, makePlatformAdmin, rpc, signIn, stackUp } from "./harness";

/*
 * The 14-day Pro trial against the real dev worker: an organisation created through better-auth gets it (the hook calls the
 * root shard), the same person gets none for a second organisation, and a second organisation with a trial that verifies a
 * host another one verified loses its trial (a job from the organisation's shard to the root shard).
 */

const up = await stackUp();
const DAY = 24 * 60 * 60 * 1000;
const run = Date.now().toString(36);

interface Listed {
    plan: string;
    trialEndsAt?: number;
}

const listed = (session: Parameters<typeof rpc>[0], organizationId: string) => rpc<Listed>(session, "sites:list", {}, organizationId);

/** The shard learns the trial through a job the root schedules; wait for it. */
const until = async <T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> => {
    let value = await read();

    for (let attempt = 0; attempt < 40 && !done(value); attempt += 1) {
        await new Promise((resolve) => {
            setTimeout(resolve, 250);
        });
        value = await read();
    }

    return value;
};

describe.skipIf(!up)("the Pro trial (real dev worker)", () => {
    it("a new organisation is Pro for 14 days, a second one of the same person gets none, a shared host ends the later trial", async () => {
        const first = await signIn(`it-trial-a-${run}@example.com`, "Trial A");
        const orgA = await createOrganization(first, "Trial Agentur A", { trial: true });
        const a = await until(
            () => listed(first, orgA),
            (value) => value.value?.plan === "pro",
        );

        expect(a.value?.plan).toBe("pro");
        expect(Math.abs((a.value?.trialEndsAt ?? 0) - (Date.now() + 14 * DAY))).toBeLessThan(5 * 60 * 1000);

        // the trial's seats: Pro allows a second member, so an invitation is not refused for the Free plan's one seat
        const invited = await fetch(`${BASE}/api/auth/organization/invite-member`, {
            body: JSON.stringify({ email: `it-trial-guest-${run}@example.com`, organizationId: orgA, role: "member" }),
            headers: { "content-type": "application/json", cookie: first.cookie, origin: BASE },
            method: "POST",
        });

        expect(invited.status, await invited.text()).toBe(200);

        // the same person, a second organisation: no trial
        const second = await createOrganization(first, "Trial Agentur A2", { trial: true });

        await new Promise((resolve) => {
            setTimeout(resolve, 1500);
        });

        expect((await listed(first, second)).value).toMatchObject({ plan: "free" });
        expect((await listed(first, second)).value?.trialEndsAt).toBeUndefined();

        // another person, another organisation: a trial of its own
        const other = await signIn(`it-trial-b-${run}@example.com`, "Trial B");
        const orgB = await createOrganization(other, "Trial Agentur B", { trial: true });

        await until(
            () => listed(other, orgB),
            (value) => value.value?.plan === "pro",
        );

        // two live organisations with a trial verify the same host, one after the other
        const third = await signIn(`it-trial-c-${run}@example.com`, "Trial C");
        const orgC = await createOrganization(third, "Trial Agentur C", { trial: true });

        await until(
            () => listed(third, orgC),
            (value) => value.value?.plan === "pro",
        );

        const host = `trial-${run}.de`;
        const verify = async (session: typeof other, organizationId: string): Promise<void> => {
            const seeded = await rpc(session, "dev:seedDemo", { plan: "free", sites: [{ address: host, name: "Gemeinsam", reports: [], verified: false }] }, organizationId);

            expect(seeded.ok, seeded.message).toBe(true);

            const sites = await rpc<{ sites: { site: { _id: string } }[] }>(session, "sites:list", {}, organizationId);
            const siteId = sites.value?.sites[0]?.site._id ?? "";

            expect(await rpc(session, "dev:skipVerification", { siteId }, organizationId)).toMatchObject({ ok: true });
        };

        await verify(other, orgB);
        // the job to the root shard has run when the later organisation's verification ends its trial
        await new Promise((resolve) => {
            setTimeout(resolve, 1500);
        });
        await verify(third, orgC);

        const admin = await signIn(`it-trial-admin-${run}@example.com`, "Trial Admin");

        makePlatformAdmin(admin);

        const trials = await until(
            () => rpc<{ endedReason?: string; organizationId: string }[]>(admin, "trials:adminTrials", { organizationIds: [orgB, orgC] }),
            (value) => value.value?.find((trial) => trial.organizationId === orgC)?.endedReason === "host",
        );

        expect(trials.value?.find((trial) => trial.organizationId === orgC)).toMatchObject({ endedReason: "host" });
        expect(trials.value?.find((trial) => trial.organizationId === orgB)?.endedReason).toBeUndefined();

        // the shard of the later organisation learned it
        const afterC = await until(
            () => listed(third, orgC),
            (value) => value.value?.trialEndsAt === undefined,
        );

        expect(afterC.value?.trialEndsAt).toBeUndefined();
        expect((await listed(other, orgB)).value?.plan).toBe("pro");

        // a person who is not a platform admin cannot read or change a trial
        expect(await rpc(first, "trials:adminEnd", { organizationId: orgB })).toMatchObject({ code: "FORBIDDEN", ok: false });
        expect(await rpc(admin, "trials:adminEnd", { organizationId: orgB })).toMatchObject({ ok: true, value: { ended: true } });
        expect((await until(() => listed(other, orgB), (value) => value.value?.plan === "free")).value?.plan).toBe("free");
    }, 120_000);
});
