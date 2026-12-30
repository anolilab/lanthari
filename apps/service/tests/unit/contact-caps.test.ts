import { setupI18n } from "@lingui/core";
import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as clientRecords from "../../lunora/client-records";
import * as clients from "../../lunora/clients";
import * as contactCaps from "../../lunora/contact-caps";
import { MAX_CONTACT_CAP_PER_CLIENT, MAX_CONTACT_CAP_PER_ORGANIZATION, MAX_CONTACTS_PER_CLIENT } from "../../lunora/lib/permissions";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { errorMessage } from "../../src/lib/errors";

/** The platform's organisations: a global table, which the unit tests' shard cannot hold. */
const known = vi.hoisted(() => new Set<string>());

vi.mock("../../lunora/lib/organization-known", () => ({
    organizationKnown: async (_ctx: unknown, organizationId: string) => known.has(organizationId),
}));

/* A platform admin sets the contact caps of an organisation (plan 037, step 3): who may, what is allowed, and that the checks and the reads follow the caps. */

const ORG = "org_1";
const ROOT = "__root__";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const admin = { appRole: "admin", userId: "admin_1" };

let opened: { close: () => void }[] = [];

const open = <T extends { close: () => void }>(harness: T): T => {
    opened.push(harness);

    return harness;
};

afterEach(() => {
    known.clear();

    for (const harness of opened) {
        harness.close();
    }

    opened = [];
});

/** The root shard with one organisation the platform knows. */
const root = async () => {
    known.add(ORG);

    return open(lunoraTest(schema, { shardKey: ROOT }));
};

/** An Agency organisation's shard, with `count` clients (filled straight into the table: the caps are what is tested, not the rate limit of creating one). */
const shard = async (count = 2) => {
    const t = open(lunoraTest(schema, { shardKey: ORG }).withIdentity(owner));

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const ids = await t.run(async (ctx) => {
        const made = [];

        for (let index = 0; index < count; index += 1) {
            made.push(
                await ctx.db.insert("clients", { createdAt: ctx.now, name: `Kunde ${String(index)}`, nameKey: `kunde ${String(index)}`, organizationId: ORG }),
            );
        }

        return made;
    });

    return { ids, t };
};

const setCaps = (t: Awaited<ReturnType<typeof shard>>["t"], perClient: number | null, perOrganization: number | null, version = 1) =>
    t.run((ctx) => ctx.runMutation(contactCaps.applyCaps, { organizationId: ORG, perClient, perOrganization, version }));

describe("setting the caps", () => {
    it("is for a platform admin: an organisation's owner, who would raise their own cap, and a visitor are refused", async () => {
        const t = await root();

        await expect(t.withIdentity(owner).mutation(contactCaps.adminSet, { organizationId: ORG, perClient: 20, perOrganization: null })).rejects.toMatchObject(
            { code: "FORBIDDEN" },
        );
        await expect(t.withIdentity(owner).query(contactCaps.adminCaps, { organizationIds: [ORG] })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.mutation(contactCaps.adminSet, { organizationId: ORG, perClient: 20, perOrganization: null })).rejects.toMatchObject({
            code: "UNAUTHORIZED",
        });
        expect(await t.run((ctx) => ctx.db.query("contact_caps").first())).toBeNull();
        expect(t.scheduler.list()).toHaveLength(0);
    });

    it("keeps each cap within 1 and its ceiling, and refuses an organisation the platform does not know", async () => {
        const t = (await root()).withIdentity(admin);

        for (const perClient of [0, -1, 2.5, MAX_CONTACT_CAP_PER_CLIENT + 1]) {
            await expect(t.mutation(contactCaps.adminSet, { organizationId: ORG, perClient, perOrganization: null })).rejects.toMatchObject({
                code: "VALIDATION_ERROR",
            });
        }

        for (const perOrganization of [0, 0.5, MAX_CONTACT_CAP_PER_ORGANIZATION + 1]) {
            await expect(t.mutation(contactCaps.adminSet, { organizationId: ORG, perClient: null, perOrganization })).rejects.toMatchObject({
                code: "VALIDATION_ERROR",
            });
        }

        await expect(t.mutation(contactCaps.adminSet, { organizationId: "nobody", perClient: 20, perOrganization: null })).rejects.toMatchObject({
            code: "NOT_FOUND",
        });
        expect(
            await t.mutation(contactCaps.adminSet, {
                organizationId: ORG,
                perClient: MAX_CONTACT_CAP_PER_CLIENT,
                perOrganization: MAX_CONTACT_CAP_PER_ORGANIZATION,
            }),
        ).toEqual({
            organizationId: ORG,
            perClient: MAX_CONTACT_CAP_PER_CLIENT,
            perOrganization: MAX_CONTACT_CAP_PER_ORGANIZATION,
        });
    });

    it("stores what was set, lists it, and pushes it to the organisation's own shard on every save", async () => {
        const t = (await root()).withIdentity(admin);

        await t.mutation(contactCaps.adminSet, { organizationId: ORG, perClient: 20, perOrganization: null });
        await t.mutation(contactCaps.adminSet, { organizationId: ORG, perClient: null, perOrganization: 150 });

        expect(await t.query(contactCaps.adminCaps, { organizationIds: [ORG, "other"] })).toEqual([
            { organizationId: ORG, perClient: null, perOrganization: 150 },
        ]);

        const pushes = t.scheduler.list().map((job) => job.args as { perClient: number | null; perOrganization: number | null; version: number });

        expect(t.scheduler.list().map((job) => job.functionPath)).toEqual(["contact_caps:applyCaps", "contact_caps:applyCaps"]);
        expect(pushes[1]).toMatchObject({ perClient: null, perOrganization: 150 });
        expect(pushes[1]!.version).toBeGreaterThan(pushes[0]!.version);
    });

    it("saving the same values again pushes again, so a push that never arrived is repaired", async () => {
        const t = (await root()).withIdentity(admin);

        await t.mutation(contactCaps.adminSet, { organizationId: ORG, perClient: 20, perOrganization: null });
        await t.mutation(contactCaps.adminSet, { organizationId: ORG, perClient: 20, perOrganization: null });

        const pushes = t.scheduler.list().map((job) => job.args as { perClient: number | null; perOrganization: number | null; version: number });

        expect(pushes).toHaveLength(2);
        expect(pushes[1]).toMatchObject({ perClient: 20, perOrganization: null });
        expect(pushes[1]!.version).toBeGreaterThan(pushes[0]!.version);

        // The first push was lost: the second one alone brings the shard to the caps.
        const { t: shardT } = await shard();

        await shardT.run((ctx) =>
            ctx.runMutation(contactCaps.applyCaps, { organizationId: ORG, perClient: 20, perOrganization: null, version: pushes[1]!.version }),
        );

        expect(await shardT.query(clients.overview, {})).toMatchObject({ maxPerClient: 20 });
    });

    it("is applied on the organisation's own shard only, and a push that lands late is dropped", async () => {
        const { t } = await shard();

        await expect(
            t.run((ctx) => ctx.runMutation(contactCaps.applyCaps, { organizationId: "org_2", perClient: 20, perOrganization: null, version: 1 })),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        await setCaps(t, 20, 200, 5);
        await setCaps(t, 1, 1, 4);

        expect(await t.query(clients.overview, {})).toMatchObject({ maxPerClient: 20, maxPerOrganization: 200 });

        await setCaps(t, null, null, 6);

        expect(await t.query(clients.overview, {})).toMatchObject({ maxPerClient: MAX_CONTACTS_PER_CLIENT, maxPerOrganization: 100 });
    });
});

describe("what the screens are told and what is refused at a raised or lowered cap", () => {
    it("the overview and the list answer the effective numbers and the count", async () => {
        const { ids, t } = await shard();

        await setCaps(t, 25, 250);
        await t.run(async (ctx) => {
            for (let index = 0; index < 12; index += 1) {
                await ctx.db.insert("client_contacts", { clientId: ids[0]!, createdAt: ctx.now, organizationId: ORG, userId: `p${String(index)}` });
            }
        });

        expect(await t.query(clients.overview, {})).toMatchObject({ maxPerClient: 25, maxPerOrganization: 250 });
        expect(await t.query(clientRecords.list, {})).toMatchObject({ contactsInOrganization: 12, maxContactsPerClient: 25, maxContactsPerOrganization: 250 });
    });

    it("a client takes contacts up to the raised cap and no more", async () => {
        const { ids, t } = await shard();

        await setCaps(t, 15, null);
        await t.run(async (ctx) => {
            for (let index = 0; index < MAX_CONTACTS_PER_CLIENT + 4; index += 1) {
                await ctx.db.insert("client_contacts", { clientId: ids[0]!, createdAt: ctx.now, organizationId: ORG, userId: `p${String(index)}` });
            }
        });

        await t.mutation(clients.invite, { clientId: ids[0]!, email: "ok@example.de" });
        await expect(t.mutation(clients.invite, { clientId: ids[0]!, email: "more@example.de" })).rejects.toMatchObject({
            code: "UNPROCESSABLE",
            message: "contacts: client",
        });
    });

    it("a lowered cap refuses more and takes nothing away: every contact is still listed and goes with the client", async () => {
        const { ids, t } = await shard();

        await t.run(async (ctx) => {
            for (let index = 0; index < 3; index += 1) {
                await ctx.db.insert("client_contacts", { clientId: ids[0]!, createdAt: ctx.now, organizationId: ORG, userId: `p${String(index)}` });
            }
        });
        await setCaps(t, 1, null);

        expect((await t.query(clients.overview, {})).contacts).toHaveLength(3);
        await expect(t.mutation(clients.invite, { clientId: ids[0]!, email: "more@example.de" })).rejects.toMatchObject({ message: "contacts: client" });
        expect(await t.mutation(clientRecords.remove, { clientId: ids[0]! })).toMatchObject({ contacts: 3 });
        expect(await t.run((ctx) => ctx.db.query("client_contacts").collect())).toHaveLength(0);
    });

    it("the reads cover the highest caps: 500 people over 99 full clients still refuse the next one, and the list counts every contact", async () => {
        const { ids, t } = await shard(100);

        await setCaps(t, MAX_CONTACT_CAP_PER_CLIENT, MAX_CONTACT_CAP_PER_ORGANIZATION);
        await t.run(async (ctx) => {
            // Client i holds 50 of the 500 people, so each person is a contact of ten clients: 4950 rows, far above what the defaults ever needed to read.
            for (let client = 0; client < 99; client += 1) {
                for (let index = 0; index < MAX_CONTACT_CAP_PER_CLIENT; index += 1) {
                    await ctx.db.insert("client_contacts", {
                        clientId: ids[client]!,
                        createdAt: ctx.now,
                        organizationId: ORG,
                        userId: `p${String((client * MAX_CONTACT_CAP_PER_CLIENT + index) % MAX_CONTACT_CAP_PER_ORGANIZATION)}`,
                    });
                }
            }
        });

        const overview = await t.query(clients.overview, {});
        const list = await t.query(clientRecords.list, {});

        expect(overview.contacts).toHaveLength(99 * MAX_CONTACT_CAP_PER_CLIENT);
        expect(list.contactsInOrganization).toBe(MAX_CONTACT_CAP_PER_ORGANIZATION);
        expect(list.clients.filter((row) => row.contacts === MAX_CONTACT_CAP_PER_CLIENT)).toHaveLength(99);
        await expect(t.mutation(clients.invite, { clientId: ids[99]!, email: "late@example.de" })).rejects.toMatchObject({ message: "contacts: organization" });
        await expect(t.mutation(clients.invite, { clientId: ids[0]!, email: "late@example.de" })).rejects.toMatchObject({ message: "contacts: client" });
    });

    it("the reads cover the highest caps for invitations too: 450 invitations and 50 people fill 500", async () => {
        const { ids, t } = await shard(11);

        await setCaps(t, MAX_CONTACT_CAP_PER_CLIENT, MAX_CONTACT_CAP_PER_ORGANIZATION);
        await t.run(async (ctx) => {
            for (let index = 0; index < 50; index += 1) {
                await ctx.db.insert("client_contacts", { clientId: ids[0]!, createdAt: ctx.now, organizationId: ORG, userId: `p${String(index)}` });
            }

            for (let index = 0; index < 450; index += 1) {
                // Nine clients hold 50 invitations each.
                await ctx.db.insert("client_invites", {
                    clientIds: [ids[1 + (index % 9)]!],
                    createdAt: ctx.now,
                    email: `i${String(index)}@example.de`,
                    expiresAt: ctx.now + 100_000,
                    invitedBy: "u1",
                    organizationId: ORG,
                });
            }
        });

        expect((await t.query(clients.overview, {})).invites).toHaveLength(450);
        await expect(t.mutation(clients.invite, { clientId: ids[10]!, email: "late@example.de" })).rejects.toMatchObject({ message: "contacts: organization" });
    });
});

describe("the refusal in German", () => {
    const i18n = setupI18n({ locale: "de", messages: { de: {} } });
    const refusal = (message: string) => errorMessage(Object.assign(new Error(message), { code: "UNPROCESSABLE" }), i18n);

    it("says which cap was reached and what to do, and keeps the general line for any other refusal", () => {
        expect(refusal("contacts: client")).toMatch(/Dieser Kunde.*Höchstzahl.*Zugang/);
        expect(refusal("contacts: organization")).toMatch(/Deine Organisation.*Höchstzahl.*Zugang/);
        expect(refusal("contacts: other")).toBe("Das ist im Moment nicht möglich.");
        expect(refusal("a client may have at most 10 contacts")).toBe("Das ist im Moment nicht möglich.");
    });
});
