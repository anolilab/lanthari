import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { action, v } from "#lunora/_generated/server.js";
import * as clientRecords from "../../lunora/client-records";
import * as clients from "../../lunora/clients";
import { MAX_CONTACTS_PER_CLIENT, MAX_CONTACTS_PER_ORGANIZATION } from "../../lunora/lib/permissions";
import * as ratelimit from "../../lunora/ratelimit";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";

/*
 * Adding a client member to one more client, from the client's page (plan 034): the same checks as an invitation, and the person
 * must be a member of THIS organisation with the client role, which only better-auth's member record can say.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const admin = { ...owner, orgRole: "admin", userId: "u2" };
const member = { ...owner, orgRole: "member", userId: "u3" };
const client = { activeOrganizationId: ORG, orgRole: "client", userId: "c1" };

/** Better-auth's member records, as `organization:user` to role. */
const roles = vi.hoisted(() => new Map<string, string>());

vi.mock("../../lunora/lib/client-member", () => ({
    memberRoleOf: async (organizationId: string, userId: string) => roles.get(`${organizationId}:${userId}`) ?? null,
}));

/** A public door onto `clients.addContact`, because the harness only calls an action through another function. */
const callAdd = action
    .input({ clientId: v.id("clients"), userId: v.string() })
    .action(async ({ args, ctx }): Promise<null> => ctx.runAction(clients.addContact, args));

let current: ReturnType<typeof lunoraTest> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
    roles.clear();
});

const world = async (plan = "agency") => {
    const t = (current = lunoraTest(schema, {
        functions: {
            "clients:addContact": clients.addContact,
            "clients:addContactChecked": clients.addContactChecked,
            "ratelimit:readBucket": ratelimit.readBucket,
            "ratelimit:writeBucket": ratelimit.writeBucket,
        },
        shardKey: ORG,
    }).withIdentity(owner));

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    const clientId = await t.mutation(clientRecords.create, { name: "Kunde A" });
    const otherId = await t.mutation(clientRecords.create, { name: "Kunde B" });

    return { clientId, otherId, t };
};

const add = (w: Awaited<ReturnType<typeof world>>, userId: string, identity: Record<string, unknown> = owner, clientId = w.clientId) =>
    w.t.withIdentity(identity as typeof owner).action(callAdd, { clientId, userId } as never);

const contactsOf = async (w: Awaited<ReturnType<typeof world>>): Promise<string[]> =>
    (await w.t.run((ctx) => ctx.db.query("client_contacts").collect())).map((row) => row.userId).sort();

describe("adding a client member to a client", () => {
    it("lets an owner and an admin add a member who holds the client role of this organisation, counted once", async () => {
        const w = await world();

        roles.set(`${ORG}:c1`, "client");
        roles.set(`${ORG}:c2`, "client");

        await add(w, "c1");
        await add(w, "c1");
        await add(w, "c2", admin);
        await add(w, "c1", owner, w.otherId);

        expect(await contactsOf(w)).toEqual(["c1", "c1", "c2"]);
    });

    it("writes one history entry for an added contact, by the staff member who added them, and none when the person was a contact already", async () => {
        const w = await world();

        roles.set(`${ORG}:c1`, "client");
        await add(w, "c1", admin);
        await add(w, "c1");

        const history = await w.t.query(clients.history, { clientId: w.clientId });

        expect(history.map(({ at, ...row }) => row)).toEqual([{ action: "client.contact_added", actorId: "u2", subjectId: "c1" }]);
        expect(await w.t.query(clients.history, { clientId: w.otherId })).toEqual([]);
    });

    it("stops at ten contacts of the client and at a hundred people of the organisation, an invitation counted like a person", async () => {
        const w = await world();

        for (const userId of ["new", "late"]) {
            roles.set(`${ORG}:${userId}`, "client");
        }

        await w.t.run(async (ctx) => {
            for (let index = 0; index < MAX_CONTACTS_PER_CLIENT; index += 1) {
                await ctx.db.insert("client_contacts", { clientId: w.clientId, createdAt: ctx.now, organizationId: ORG, userId: `held-${String(index)}` });
            }
        });

        await expect(add(w, "new")).rejects.toMatchObject({ code: "UNPROCESSABLE", message: "contacts: client" });
        // Another client with room takes the same person: the cap is the client's.
        await add(w, "new", owner, w.otherId);

        const third = await w.t.mutation(clientRecords.create, { name: "Kunde C" });

        await w.t.run(async (ctx) => {
            for (let index = 0; index < MAX_CONTACTS_PER_ORGANIZATION - MAX_CONTACTS_PER_CLIENT - 2; index += 1) {
                await ctx.db.insert("client_contacts", { clientId: w.otherId, createdAt: ctx.now, organizationId: ORG, userId: `many-${String(index)}` });
            }

            await ctx.db.insert("client_invites", {
                clientIds: [w.otherId],
                createdAt: ctx.now,
                email: "offen@example.de",
                expiresAt: ctx.now + 100_000,
                invitedBy: "u1",
                organizationId: ORG,
            });
        });

        // 10 + 1 (`new`) + 88 + 1 invitation = 100 people: nobody new fits.
        await expect(add(w, "late", owner, third)).rejects.toMatchObject({
            code: "UNPROCESSABLE",
            message: "contacts: organization",
        });
        // Someone already counted gets one more client without counting twice.
        await add(w, "new", owner, third);
    });

    it("refuses a plan without client access", async () => {
        const w = await world("pro");

        roles.set(`${ORG}:c1`, "client");
        await expect(add(w, "c1")).rejects.toMatchObject({ code: "PLAN_LIMIT" });
        expect(await contactsOf(w)).toEqual([]);
    });

    it("refuses anyone who is not a client member of this organisation: staff, a user of another organisation, a stranger", async () => {
        const w = await world();

        roles.set(`${ORG}:u1`, "owner");
        roles.set(`${ORG}:u2`, "admin");
        roles.set(`${ORG}:u3`, "member");
        roles.set(`${ORG}:u4`, "viewer");
        roles.set(`${ORG}:u5`, "client,admin");
        roles.set("org_2:c9", "client");

        for (const userId of ["u1", "u2", "u3", "u4", "u5", "c9", "nobody"]) {
            await expect(add(w, userId), userId).rejects.toMatchObject({ code: "NOT_FOUND" });
        }

        expect(await contactsOf(w)).toEqual([]);
    });

    it("refuses a client that is not of this organisation", async () => {
        const w = await world();

        roles.set(`${ORG}:c1`, "client");
        await w.t.mutation(clientRecords.remove, { clientId: w.otherId });
        await expect(add(w, "c1", owner, w.otherId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("refuses a member, a viewer, a client and a caller with no session", async () => {
        const w = await world();

        roles.set(`${ORG}:c1`, "client");

        for (const identity of [member, { ...owner, orgRole: "viewer", userId: "u4" }, client]) {
            await expect(add(w, "c1", identity), JSON.stringify(identity)).rejects.toMatchObject({ code: "FORBIDDEN" });
        }

        await expect(w.t.withIdentity(null as never).action(callAdd, { clientId: w.clientId, userId: "c1" } as never)).rejects.toMatchObject({
            code: "UNAUTHORIZED",
        });
        expect(await contactsOf(w)).toEqual([]);
    });
});
