import { lunoraTest } from "@lunora/testing";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { organization } from "better-auth/plugins";
import { afterEach, describe, expect, it } from "vitest";

import { BUSINESS_CONFIRMATION_MESSAGE, COMPANY_NAME_MESSAGE } from "../../lunora/lib/business-confirmation";
import { organizationAccess, organizationRoles } from "../../lunora/lib/org-roles";
import type { AcceptanceDeps } from "../../lunora/lib/require-business";
import { recordAcceptance, requireBusinessConfirmation } from "../../lunora/lib/require-business";
import * as privacy from "../../lunora/privacy";
import schema from "../../lunora/schema";
import * as termsAcceptance from "../../lunora/terms-acceptance";
import { TERMS_VERSION } from "../../src/lib/terms-version";

const ORG = "org_1";

/** The real organization endpoints over an in-memory database, with the service's roles and its `beforeCreateOrganization` hook. */
const setup = async (deps?: Partial<AcceptanceDeps>) => {
    const recorded: Parameters<AcceptanceDeps["record"]>[0][] = [];
    const database: Record<string, any[]> = { account: [], invitation: [], member: [], organization: [], session: [], user: [], verification: [] };
    const auth = betterAuth({
        baseURL: "http://localhost:3000",
        database: memoryAdapter(database),
        emailAndPassword: { enabled: true },
        plugins: [
            organization({
                ac: organizationAccess,
                organizationHooks: {
                    afterCreateOrganization: recordAcceptance({
                        record: deps?.record ?? (async (acceptance) => void recorded.push(acceptance)),
                        undo:
                            deps?.undo ??
                            (async (organizationId) => {
                                database.member = database.member.filter((row: { organizationId?: string }) => row.organizationId !== organizationId);
                                database.organization = database.organization.filter((row: { id?: string }) => row.id !== organizationId);
                            }),
                    }),
                    beforeCreateOrganization: requireBusinessConfirmation,
                },
                roles: organizationRoles,
            }),
        ],
        secret: "a-secret-long-enough-for-the-test-instance-1234", // secret-scanner:allow -- a made-up secret for the test auth instance, no credential.
    });
    const { headers, response } = await auth.api.signUpEmail({ asResponse: false, body: { email: "owner@example.com", name: "owner", password: "Test-Passw0rd-1!" }, returnHeaders: true }); // secret-scanner:allow -- a made-up password for the test sign-up, no credential.
    const cookie = headers
        .getSetCookie()
        .map((line) => line.split(";")[0])
        .join("; ");
    const create = async (metadata: Record<string, unknown> | undefined, slug = "agentur") =>
        auth.api.createOrganization({ body: { name: "Agentur", slug, ...(metadata === undefined ? {} : { metadata }) }, headers: new Headers({ cookie }) });

    return { auth, create, database, recorded, userId: response.user.id, cookie };
};

describe("creating an organisation is gated on the business confirmation (§ 14 BGB)", () => {
    it("refuses a creation with no confirmation at all", async () => {
        const { create, database } = await setup();

        await expect(create(undefined)).rejects.toMatchObject({ body: { code: "BUSINESS_CONFIRMATION_REQUIRED", message: BUSINESS_CONFIRMATION_MESSAGE } });
        expect(database.organization).toHaveLength(0);
        expect(database.member).toHaveLength(0);
    });

    it("refuses a confirmation that is not the boolean true", async () => {
        const { create } = await setup();

        for (const businessConfirmed of [false, "true", 1, null]) {
            await expect(create({ businessConfirmed, companyName: "Muster GmbH" })).rejects.toMatchObject({ body: { code: "BUSINESS_CONFIRMATION_REQUIRED" } });
        }
    });

    it("refuses a confirmed creation without a company name, with a blank one and with one that is too short or too long", async () => {
        const { create, database } = await setup();

        for (const companyName of [undefined, "", "   ", " a ", 42, "x".repeat(121)]) {
            await expect(create({ businessConfirmed: true, ...(companyName === undefined ? {} : { companyName }) })).rejects.toMatchObject({ body: { code: "COMPANY_NAME_REQUIRED", message: COMPANY_NAME_MESSAGE } });
        }

        expect(database.organization).toHaveLength(0);
    });

    it("refuses the server-side call without a request, too: the gate is not in the form or the route", async () => {
        const { auth, userId } = await setup();

        await expect(auth.api.createOrganization({ body: { name: "Agentur", slug: "agentur", userId } })).rejects.toMatchObject({ body: { code: "BUSINESS_CONFIRMATION_REQUIRED" } });
    });

    it("creates the organisation when the person confirms and names the company, with 2 and with 120 characters", async () => {
        const { create, database } = await setup();

        await expect(create({ businessConfirmed: true, companyName: "  Muster GmbH  " })).resolves.toMatchObject({ name: "Agentur" });
        await expect(create({ businessConfirmed: true, companyName: "ab" }, "zwei")).resolves.toBeDefined();
        await expect(create({ businessConfirmed: true, companyName: "x".repeat(120) }, "lang")).resolves.toBeDefined();
        expect(database.organization).toHaveLength(3);
    });

    it("leaves an existing organisation as it is: only the creation is gated", async () => {
        const { auth, cookie, database, userId } = await setup();

        // An organisation from before the gate: no confirmation in its metadata, no acceptance row.
        database.organization.push({ createdAt: new Date(), id: "old", logo: null, metadata: null, name: "Alt", slug: "alt" } as never);
        database.member.push({ createdAt: new Date(), id: "old-m", organizationId: "old", role: "owner", userId } as never);

        const headers = new Headers({ cookie });

        await expect(auth.api.setActiveOrganization({ body: { organizationId: "old" }, headers })).resolves.toMatchObject({ id: "old" });
        await expect(auth.api.updateOrganization({ body: { data: { name: "Alt neu" }, organizationId: "old" }, headers })).resolves.toMatchObject({ name: "Alt neu" });
        await expect(auth.api.listOrganizations({ headers })).resolves.toHaveLength(1);
    });
});

describe("a creation that goes through, end to end", () => {
    it("hands the writer the organisation, the creator and the trimmed company name, as better-auth passes them to the hook", async () => {
        const { create, recorded, userId } = await setup();
        const created = await create({ businessConfirmed: true, companyName: "  Muster GmbH  ", ref: "abc" });

        expect(recorded).toEqual([{ companyName: "Muster GmbH", organizationId: created.id, userId }]);
    });

    it("fails the creation and removes the organisation and its member when the acceptance cannot be written", async () => {
        const { create, database } = await setup({
            record: async () => {
                throw new Error("the shard is down");
            },
        });

        await expect(create({ businessConfirmed: true, companyName: "Muster GmbH" })).rejects.toMatchObject({ body: { code: "TERMS_ACCEPTANCE_FAILED" } });
        expect(database.organization).toHaveLength(0);
        expect(database.member).toHaveLength(0);
    });
});

describe("the acceptance of the terms", () => {
    let current: ReturnType<typeof lunoraTest> | undefined;

    afterEach(() => current?.close());

    const shard = (key = ORG) => (current = lunoraTest(schema, { functions: { "privacy:eraseOrganization": privacy.eraseOrganization, "terms_acceptance:record": termsAcceptance.record }, shardKey: key }));
    const rows = (t: ReturnType<typeof lunoraTest>) => t.run((ctx) => ctx.db.query("terms_acceptances").collect());

    it("stores the user, the organisation, the terms version, the company name and the time", async () => {
        const t = shard();
        const before = Date.now();

        await t.run((ctx) => ctx.runMutation(termsAcceptance.record, { companyName: "  Muster GmbH ", organizationId: ORG, userId: "u1" }));

        const [row] = await rows(t);

        expect(await rows(t)).toHaveLength(1);
        expect(row).toMatchObject({ companyName: "Muster GmbH", organizationId: ORG, termsVersion: TERMS_VERSION, userId: "u1" });
        expect(row?.acceptedAt).toBeGreaterThanOrEqual(before - 1000);
        expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it("keeps the first acceptance when the hook runs twice", async () => {
        const t = shard();

        await t.run((ctx) => ctx.runMutation(termsAcceptance.record, { companyName: "Erste GmbH", organizationId: ORG, userId: "u1" }));
        await t.run((ctx) => ctx.runMutation(termsAcceptance.record, { companyName: "Zweite GmbH", organizationId: ORG, userId: "u2" }));

        expect(await rows(t)).toMatchObject([{ companyName: "Erste GmbH", userId: "u1" }]);
    });

    it("refuses a name that is too short and a wrong shard", async () => {
        const t = shard();

        await expect(t.run((ctx) => ctx.runMutation(termsAcceptance.record, { companyName: " a ", organizationId: ORG, userId: "u1" }))).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(t.run((ctx) => ctx.runMutation(termsAcceptance.record, { companyName: "Muster GmbH", organizationId: "org_2", userId: "u1" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(await rows(t)).toHaveLength(0);
    });

    it("is erased with the organisation", async () => {
        const t = shard();

        await t.run((ctx) => ctx.runMutation(termsAcceptance.record, { companyName: "Muster GmbH", organizationId: ORG, userId: "u1" }));
        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));

        expect(await rows(t)).toHaveLength(0);
    });
});
