/** A later version of the terms: who is asked, what is stored, and that nobody is locked out (§ 9 of the terms). */
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { lunoraTest } from "@lunora/testing";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as privacy from "../../lunora/privacy";
import schema from "../../lunora/schema";
import * as termsAcceptance from "../../lunora/terms-acceptance";
import { changesSince, TERMS_CHANGES } from "../../src/lib/terms-changes";
import { TERMS_VERSION } from "../../src/lib/terms-version";

let pending: unknown;
const queries: unknown[][] = [];

vi.mock("@lunora/react", () => ({
    useMutation: () => ({ mutate: async () => undefined, pending: false }),
    useQuery: (...args: unknown[]) => {
        queries.push(args);

        return pending;
    },
}));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children, to }: { children: unknown; to: string }) => createElement("a", { href: to }, children as never) }));
vi.mock("~/components/app/gate", () => {
    const Box = ({ children, title }: { children: unknown; title?: unknown }) => createElement("div", null, title as never, children as never);

    return { Gate: Box, GateBody: Box, GateFoot: Box };
});

const ORG = "org_1";
const OLD = "2026-12-14";

const base = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };

describe("the owner's answer to a later version", () => {
    let current: ReturnType<typeof lunoraTest> | undefined;

    afterEach(() => {
        vi.useRealTimers();
        current?.close();
    });

    const shard = () => (current = lunoraTest(schema, { functions: { "privacy:eraseOrganization": privacy.eraseOrganization }, shardKey: ORG }));
    const accepted = (t: ReturnType<typeof lunoraTest>, termsVersion: string) =>
        t.run((ctx) => ctx.db.insert("terms_acceptances", { acceptedAt: 1, companyName: "Muster GmbH", organizationId: ORG, termsVersion, userId: "u1" }));
    const answers = (t: ReturnType<typeof lunoraTest>) => t.run((ctx) => ctx.db.query("terms_answers").collect());

    it("is asked of an organisation on an earlier version and of one with no record, not of one on this version", async () => {
        const t = shard();

        await expect(t.withIdentity(base).query(termsAcceptance.pending, {})).resolves.toEqual({ accepted: null, declined: false, version: TERMS_VERSION });
        await accepted(t, OLD);
        await expect(t.withIdentity(base).query(termsAcceptance.pending, {})).resolves.toEqual({ accepted: OLD, declined: false, version: TERMS_VERSION });
    });

    it("is not asked of an organisation created under this version", async () => {
        const t = shard();

        await accepted(t, TERMS_VERSION);
        await expect(t.withIdentity(base).query(termsAcceptance.pending, {})).resolves.toBeNull();
    });

    it("stores who agreed to which version and when, once, and leaves the first acceptance as it was", async () => {
        const t = shard();

        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
        await accepted(t, OLD);
        await t.withIdentity(base).mutation(termsAcceptance.answer, { answer: "accepted", version: TERMS_VERSION });
        // A later answer does not move the time of the first.
        vi.setSystemTime(new Date("2026-12-01T10:05:00Z"));
        await t.withIdentity(base).mutation(termsAcceptance.answer, { answer: "accepted", version: TERMS_VERSION });

        const rows = await answers(t);

        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ answer: "accepted", organizationId: ORG, termsVersion: TERMS_VERSION, userId: "u1" });
        expect(rows[0]?.answeredAt).toBe(Date.parse("2026-12-01T10:00:00Z"));
        await expect(t.run((ctx) => ctx.db.query("terms_acceptances").collect())).resolves.toMatchObject([{ termsVersion: OLD }]);
        await expect(t.withIdentity(base).query(termsAcceptance.pending, {})).resolves.toBeNull();
    });

    it("takes a no, keeps the offer open, and lets a no become a yes but not a yes a no", async () => {
        const t = shard();

        await accepted(t, OLD);

        for (const [given, stored] of [["declined", "declined"], ["accepted", "accepted"], ["declined", "accepted"]] as const) {
            await t.withIdentity(base).mutation(termsAcceptance.answer, { answer: given, version: TERMS_VERSION });
            expect((await answers(t)).map((row) => row.answer)).toEqual([stored]);
            await expect(t.withIdentity(base).query(termsAcceptance.pending, {})).resolves.toEqual(stored === "declined" ? { accepted: OLD, declined: true, version: TERMS_VERSION } : null);
        }
    });

    it("refuses a version other than the one in force: a tab left open across a deploy agrees to nothing", async () => {
        const t = shard();

        await expect(t.withIdentity(base).mutation(termsAcceptance.answer, { answer: "accepted", version: OLD })).rejects.toMatchObject({ code: "CONFLICT" });
        await expect(answers(t)).resolves.toHaveLength(0);
    });

    it("refuses everyone but an owner acting for themselves", async () => {
        const t = shard();
        const others = [{ orgRole: "admin" }, { orgRole: "member" }, { orgRole: "viewer" }, { orgRole: "client" }, { mcpClient: "c", mcpScopes: "lanthari:read lanthari:write" }, { apiClient: "key:1", apiScopes: "read run" }, { impersonated: true }];

        for (const other of others) {
            await expect(t.withIdentity({ ...base, ...other }).mutation(termsAcceptance.answer, { answer: "accepted", version: TERMS_VERSION }), JSON.stringify(other)).rejects.toMatchObject({ code: "FORBIDDEN" });
        }

        await expect(t.withIdentity({ ...base, impersonated: true }).query(termsAcceptance.pending, {})).resolves.toBeNull();
        await expect(answers(t)).resolves.toHaveLength(0);
    });

    it("is erased with the organisation", async () => {
        const t = shard();

        await t.withIdentity(base).mutation(termsAcceptance.answer, { answer: "declined", version: TERMS_VERSION });
        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));
        await expect(answers(t)).resolves.toHaveLength(0);
    });
});

describe("the description of the changes", () => {
    it("has an entry for the version in force, newest first", () => {
        expect(TERMS_CHANGES[0]?.version).toBe(TERMS_VERSION);
        expect(TERMS_CHANGES.map((change) => change.version)).toEqual(TERMS_CHANGES.map((change) => change.version).toSorted().toReversed());
    });

    it("shows what came after the version agreed to, and everything where there is none", () => {
        expect(changesSince(TERMS_VERSION)).toEqual([]);
        expect(changesSince(OLD).map((change) => change.version)).toContain(TERMS_VERSION);
        expect(changesSince(null)).toEqual(TERMS_CHANGES);
    });
});

describe("the screen", () => {
    const i18n = setupI18n({ locale: "de", messages: { de: {} } });
    const render = async (orgRole: string, element?: ReactNode): Promise<string> => {
        const { TermsConsent } = await import("../../src/components/app/terms-consent");
        const { MeProvider } = await import("../../src/components/app/me-context");
        const screen = element ?? createElement(TermsConsent, { children: "die App", organizationName: "Muster" });

        return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(MeProvider, { value: { name: "A", organizationId: ORG, orgRole, userId: "u1" } }, screen)));
    };

    beforeEach(() => {
        queries.length = 0;
        pending = undefined;
    });

    it("shows the changes, the full text and the three ways on", async () => {
        pending = { accepted: OLD, declined: false, version: TERMS_VERSION };

        const html = await render("owner");

        for (const text of ["Neue Nutzungsbedingungen", "Haftung (§\u00A016)", 'href="/terms"', "Den Bedingungen zustimmen", "Nicht zustimmen", "Später entscheiden", "gelten deine bisherigen Bedingungen weiter"]) {
            expect(html).toContain(text);
        }

        expect(html).not.toContain("die App");
    });

    it("shows the app when there is nothing to ask and after a no", async () => {
        pending = null;
        await expect(render("owner")).resolves.toBe("die App");
        pending = { accepted: OLD, declined: true, version: TERMS_VERSION };
        await expect(render("owner")).resolves.toBe("die App");
    });

    it("holds an owner on an empty frame until the answer is there, so the app does not show and vanish", async () => {
        const html = await render("owner");

        expect(html).toContain('aria-busy="true"');
        expect(html).not.toContain("die App");
    });

    it("does not ask the server for anyone but an owner, and does not hold them", async () => {
        await expect(render("admin")).resolves.toBe("die App");
        expect(queries[0]?.[1]).toBe("skip");
    });

    it("keeps the offer in the billing settings after a no, and shows nothing there once agreed", async () => {
        const { TermsOffer } = await import("../../src/components/app/terms-consent");

        pending = { accepted: OLD, declined: true, version: TERMS_VERSION };

        const html = await render("owner", createElement(TermsOffer));

        expect(html).toContain("Den Bedingungen zustimmen");
        expect(html).not.toContain("Nicht zustimmen");
        pending = null;
        await expect(render("owner", createElement(TermsOffer))).resolves.toBe("");
        pending = undefined;
        await expect(render("admin", createElement(TermsOffer))).resolves.toBe("");
    });
});
