import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { OPERATOR_EMAIL } from "../../src/brand";
import {
    accessApplications,
    dmarcRecord,
    NOTIFICATION_EMAIL_VARIABLE,
    notificationEmail,
    notificationPolicies,
    OWNER_EMAIL_VARIABLE,
    ownerEmail,
    ownerPolicy,
    SUPPORT_FORWARD_EMAIL_VARIABLE,
    supportForwardEmail,
    supportRoute,
    turnstileWidget,
    ZONE_NAME,
    zoneSettings,
} from "../../infra/edge";

/**
 * The Access applications and the Turnstile widget of `alchemy.run.ts` are adopted from the live account by name or domain, so the values
 * in `infra/edge.ts` must be the live ones: a different domain would create a second application with a new audience tag, a different
 * widget name a new widget with a new site key and secret. Nothing here talks to Cloudflare.
 */
const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const program = readFileSync(here("../../alchemy.run.ts"), "utf8");
const EMAIL_ADDRESS = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/u;
// Built, not written out: no address appears in this file.
const OWNER = ["the-owner", "example.test"].join("@");

describe("the Access applications", () => {
    it("have the names, domains and session durations of the live applications", () => {
        expect(accessApplications.map(({ domain, name, sessionDuration }) => [name, domain, sessionDuration])).toStrictEqual([
            ["Lanthari Studio", "studio.lanthari.de", "12h"],
        ]);
    });

    it("have unique domains, because an application is found by its domain", () => {
        const domains = accessApplications.map(({ domain }) => domain);

        expect(new Set(domains).size).toBe(domains.length);
    });

    it("declare only the Studio's application, and not the site's own (made by hand, taken off by hand)", () => {
        expect(accessApplications.map(({ policy }) => policy)).toStrictEqual(["owner"]);
        expect(accessApplications.some(({ domain }) => domain.startsWith("lanthari.de"))).toBe(false);
    });

    it("use one inline policy per application, at precedence 1, with no session time of its own", () => {
        for (const policy of [ownerPolicy(OWNER, "idp")]) {
            expect(policy.precedence).toBe(1);
            expect(policy).not.toHaveProperty("sessionDuration");
            expect(policy).not.toHaveProperty("exclude");
            expect(policy).not.toHaveProperty("require");
        }
    });
});

describe("the policies", () => {
    it("allow the owner by email or the Cloudflare login method, in that order", () => {
        expect(ownerPolicy(OWNER, "cloudflare-idp-id")).toStrictEqual({
            decision: "allow",
            include: [{ email: { email: OWNER } }, { loginMethod: { id: "cloudflare-idp-id" } }],
            name: "Owner",
            precedence: 1,
        });
    });
});

describe("the owner's email address", () => {
    it("comes from the value it is given, trimmed", () => {
        expect(ownerEmail(`  ${OWNER}\n`)).toBe(OWNER);
    });

    it.each([undefined, "", "   "])("stops with a message that names the variable when the value is %j", (value) => {
        expect(() => ownerEmail(value)).toThrow(new RegExp(`${OWNER_EMAIL_VARIABLE} is not set`, "u"));
    });

    it("stops when the value is not an address, without printing it", () => {
        const attempt = () => ownerEmail("not-an-address-secret-text");

        expect(attempt).toThrow(/is not an email address/u);
        expect(attempt).not.toThrow(/secret-text/u);
    });

    it("is read from ACCESS_OWNER_EMAIL by the program, and no address is written in it or in the data", () => {
        expect(OWNER_EMAIL_VARIABLE).toBe("ACCESS_OWNER_EMAIL");
        expect(program).toContain("ownerEmail(process.env.ACCESS_OWNER_EMAIL)");

        // The table names other addresses (the mail sender's); only the row of this variable is checked.
        const docRow = readFileSync(here("../../docs/deploy-env.md"), "utf8").split("\n").filter((line) => line.startsWith(`- \`${OWNER_EMAIL_VARIABLE}\``));

        expect(docRow).toHaveLength(1);

        for (const text of [program, readFileSync(here("../../infra/edge.ts"), "utf8"), ...docRow]) {
            expect(text).not.toMatch(EMAIL_ADDRESS);
        }

        expect(JSON.stringify({ accessApplications, turnstileWidget })).not.toMatch(EMAIL_ADDRESS);
    });

    it("is set by the workflow for the plan and the apply, like the other two addresses the program needs", () => {
        const workflow = readFileSync(here("../../../../.github/workflows/deploy.yml"), "utf8");

        for (const step of ["deploy:plan", "deploy:infra"]) {
            const env = workflow.slice(0, workflow.indexOf(`vis run ${step}`)).split('"env":').at(-1);

            for (const variable of [OWNER_EMAIL_VARIABLE, NOTIFICATION_EMAIL_VARIABLE, SUPPORT_FORWARD_EMAIL_VARIABLE]) {
                expect(env, `${step} ${variable}`).toContain(`"${variable}": "\${{ secrets.${variable} }}"`);
            }
        }

        expect(workflow).not.toMatch(EMAIL_ADDRESS);
    });
});

describe("the Turnstile widget", () => {
    it("has the name, domains, mode and region of the live widget", () => {
        expect(turnstileWidget).toStrictEqual({ domains: ["lanthari.de"], mode: "managed", name: "Lanthari production", region: "world" });
    });

    it("sets none of the optional settings, so none is compared or changed", () => {
        expect(Object.keys(turnstileWidget).toSorted()).toStrictEqual(["domains", "mode", "name", "region"]);
    });
});

describe("what the program leaves with its current owner", () => {
    it("retains every Access application, login method and the widget, so removing a line never deletes a gate or the site key", () => {
        const declarations = program.match(/Cloudflare\.(?:Access\.(?:Application|IdentityProvider)|Turnstile\.Widget)\(/gu) ?? [];
        const retained = program.match(/Alchemy\.RemovalPolicy\.retain\(\)/gu) ?? [];

        // The database and the two buckets, plus the three declarations above; the queues are not retained.
        expect(declarations).toHaveLength(3);
        expect(retained.length).toBeGreaterThanOrEqual(3 + declarations.length);
    });

    it("looks the built-in Cloudflare login method up and does not declare it", () => {
        expect(program).toContain('Cloudflare.Access.IdentityProvider.lookup({ type: "cloudflare" })');
        expect(program).not.toMatch(/IdentityProvider\([^)]*type: "cloudflare"/u);
    });

    it("does not declare the Access organization or the engine's container application, and does not output the widget's secret", () => {
        expect(program).not.toMatch(/Access\.Organization\(|Containers\.|ContainerApplication\(|Cloudflare\.Container\(/u);
        expect(program).not.toMatch(/\.secret\b/u);
    });
});

/**
 * The zone settings, the DMARC record, the notification policies and the support rule were set by hand on 2026-12-19 and are adopted by what identifies
 * them. A different name creates a second policy, a different matcher a second rule, so the values here are the live ones.
 */
describe("the zone, the record, the policies and the mail rule", () => {
    it("pins the three security settings to the values that were set", () => {
        expect(zoneSettings.map(({ settingId, value }) => [settingId, value])).toStrictEqual([
            ["always_use_https", "on"],
            ["min_tls_version", "1.2"],
            ["security_header", { strictTransportSecurity: { enabled: true, includeSubdomains: false, maxAge: 86_400, nosniff: false, preload: false } }],
        ]);
    });

    it("keeps HSTS at one day, without subdomains and without preload, until it is raised on purpose", () => {
        const hsts = zoneSettings.find(({ settingId }) => settingId === "security_header")?.value;

        expect(hsts?.strictTransportSecurity).toMatchObject({ includeSubdomains: false, maxAge: 86_400, preload: false });
    });

    it("rejects mail from the apex under a strict DMARC policy, on the zone's own name", () => {
        expect(dmarcRecord).toMatchObject({ content: '"v=DMARC1; p=reject; adkim=s; aspf=s"', name: `_dmarc.${ZONE_NAME}`, ttl: 3600, type: "TXT" });
    });

    it("names the three policies exactly as they are in the account, with unique names and keys", () => {
        expect(notificationPolicies.map(({ alertType, name }) => [name, alertType])).toStrictEqual([
            ["Cloudflare incident (minor or worse)", "incident_alert"],
            ["Certificate events (Universal SSL)", "universal_ssl_event_type"],
            ["Worker: new issue detected", "workers_observability_issue_detected"],
        ]);
        expect(new Set(notificationPolicies.map(({ name }) => name)).size).toBe(notificationPolicies.length);
        expect(new Set(notificationPolicies.map(({ key }) => key)).size).toBe(notificationPolicies.length);
    });

    it("forwards the support address of brand.ts, with the name and priority of the live rule", () => {
        expect(supportRoute).toStrictEqual({ matcher: { field: "to", type: "literal", value: OPERATOR_EMAIL }, name: "support", priority: 0 });
    });

    it("forwards to an address of its own, so the owner's address can differ", () => {
        expect(supportForwardEmail(OWNER)).toBe(OWNER);
        expect(() => supportForwardEmail(undefined)).toThrow(new RegExp(`${SUPPORT_FORWARD_EMAIL_VARIABLE} is not set`, "u"));
        expect(program).toContain("Cloudflare.Email.Address.lookup({ email: supportForwardEmail(process.env.SUPPORT_FORWARD_EMAIL) })");
    });

    it("declares each of them in the program and retains each", () => {
        for (const declaration of ["Cloudflare.Zone.Setting(", "Cloudflare.DNS.Record(", "Cloudflare.Alerting.NotificationPolicy(", "Cloudflare.Email.Rule("]) {
            const at = program.indexOf(declaration);

            expect(at, declaration).toBeGreaterThan(-1);
            expect(program.slice(at, program.indexOf("yield*", at + 1) === -1 ? undefined : program.indexOf("yield*", at + 1) + 400), declaration).toContain("Alchemy.RemovalPolicy.retain()");
        }
    });

    it("looks the zone and the destination address up instead of declaring them", () => {
        expect(program).toContain("Cloudflare.Zone.Zone.lookup({ name: ZONE_NAME })");
        expect(program).toContain("Cloudflare.Email.Address.lookup(");
        expect(program).not.toMatch(/Cloudflare\.Email\.Address\(|Cloudflare\.Zone\.Zone\(|Cloudflare\.Email\.(?:Routing|CatchAll)\(/u);
    });

    it("does not declare the site's own Access application, the bypasses or the account's budget alert", () => {
        expect(JSON.stringify(accessApplications)).not.toContain('"domain":"lanthari.de"');
        expect(notificationPolicies.some(({ alertType }) => alertType === "billing_budget_alert")).toBe(false);
    });
});

describe("the notification address", () => {
    it("comes from the value it is given, trimmed, and is read by the program from CLOUDFLARE_NOTIFICATION_EMAIL", () => {
        expect(NOTIFICATION_EMAIL_VARIABLE).toBe("CLOUDFLARE_NOTIFICATION_EMAIL");
        expect(notificationEmail(`  ${OWNER}\n`)).toBe(OWNER);
        expect(program).toContain("notificationEmail(process.env.CLOUDFLARE_NOTIFICATION_EMAIL)");
    });

    it.each([undefined, "", "   "])("stops with a message that names the variable when the value is %j", (value) => {
        expect(() => notificationEmail(value)).toThrow(new RegExp(`${NOTIFICATION_EMAIL_VARIABLE} is not set`, "u"));
    });

    it("stops when the value is not an address, without printing it", () => {
        const attempt = () => notificationEmail("not-an-address-secret-text");

        expect(attempt).toThrow(/is not an email address/u);
        expect(attempt).not.toThrow(/secret-text/u);
    });

    it("is written nowhere in the program or the data", () => {
        for (const text of [program, readFileSync(here("../../infra/edge.ts"), "utf8")]) {
            expect(text).not.toMatch(EMAIL_ADDRESS);
        }
    });
});
