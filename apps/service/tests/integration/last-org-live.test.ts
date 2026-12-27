import { describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { BASE, BUSINESS, clearOrganizations, createOrganization, makePlatformAdmin, serverUp, setActive, signIn } from "./harness";

/* The organisation a person last switched to is the one the next sign-in opens, even after every session was signed out. */

const up = await serverUp();

const post = async (session: Session, path: string, body: unknown): Promise<unknown> => {
    const response = await fetch(`${BASE}/api/auth${path}`, { body: JSON.stringify(body), headers: { "content-type": "application/json", cookie: session.cookie, origin: BASE }, method: "POST" });

    return response.json().catch(() => undefined);
};

const activeOf = async (session: Session): Promise<string | undefined> => {
    const response = await fetch(`${BASE}/api/auth/get-session`, { headers: { cookie: session.cookie } });
    const body = (await response.json()) as { session?: { activeOrganizationId?: string | null } } | null;

    return body?.session?.activeOrganizationId ?? undefined;
};

describe.skipIf(!up)("the last organisation survives a sign-out (real dev worker)", () => {
    it("a new sign-in opens the organisation switched to last, in either direction", async () => {
        const email = "it-lastorg@example.com";
        const first = await signIn(email, "Last Org");
        const a = await createOrganization(first, "Erste Agentur");
        const b = ((await post(first, "/organization/create", { metadata: BUSINESS, name: "Zweite Agentur", slug: `zweite-${Date.now().toString(36)}` })) as { id: string }).id;

        for (const target of [a, b]) {
            const session = await signIn(email, "Last Org");

            await setActive(session, target);
            // Every session ends: nothing is left to read the last organisation from but the user.
            await post(session, "/revoke-sessions", {});

            const next = await signIn(email, "Last Org");

            expect(await activeOf(next)).toBe(target);
        }

        await clearOrganizations(await signIn(email, "Last Org"));
    });

    it("a switch made while support acts as the person is not remembered as theirs", async () => {
        const email = "it-lastorg-support@example.com";
        const person = await signIn(email, "Last Org Support");
        const a = await createOrganization(person, "Eigene Agentur");
        const b = ((await post(person, "/organization/create", { metadata: BUSINESS, name: "Andere Agentur", slug: `andere-${Date.now().toString(36)}` })) as { id: string }).id;

        await setActive(person, a);

        const platform = await signIn("it-lastorg-platform@example.com", "Last Org Platform");

        makePlatformAdmin(platform);

        const started = await fetch(`${BASE}/api/auth/admin/impersonate-user`, {
            body: JSON.stringify({ userId: person.userId }),
            headers: { "content-type": "application/json", cookie: platform.cookie, origin: BASE },
            method: "POST",
        });

        expect(started.status).toBe(200);

        // The impersonation's own session, as the browser holds it (the admin's cookies with the new ones over them), switches to
        // the other organisation.
        const jar = new Map(platform.cookie.split("; ").map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));

        for (const line of started.headers.getSetCookie()) {
            const pair = line.split(";")[0] ?? "";

            jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
        }

        const support: Session = { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "), userId: person.userId };

        await setActive(support, b);

        expect(await activeOf(support)).toBe(b);
        await post(person, "/revoke-sessions", {});

        expect(await activeOf(await signIn(email, "Last Org Support"))).toBe(a);

        await clearOrganizations(await signIn(email, "Last Org Support"));
    });
});
