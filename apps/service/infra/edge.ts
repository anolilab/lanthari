/**
 * What `alchemy.run.ts` declares for the Zero Trust Access application, the Turnstile widget, the zone's security settings, the DMARC record,
 * the notification policies and the support address's mail rule, as plain data, so a test can compare it with the live setup without Cloudflare
 * credentials. Every name, domain, value and duration here is meant to be the live one: the Access ones were read from the account on 2026-12-18, the
 * widget's from the owner's description (not read), the zone, DNS, notification and mail values from the account on 2026-12-19. An apply must find
 * these resources by them and change nothing: Alchemy adopts a notification policy by its exact name, a DNS record by its name and type, a mail rule
 * by its matcher, and a zone setting is a singleton that is patched only when the value differs.
 *
 * Three email addresses are NOT here and are not anywhere in the repository: `ownerEmail` takes the owner's from `ACCESS_OWNER_EMAIL` (the Access
 * policy), `notificationEmail` takes the one the notification policies write to from `CLOUDFLARE_NOTIFICATION_EMAIL`, and `supportForwardEmail` takes
 * the one the support mail is forwarded to from `SUPPORT_FORWARD_EMAIL`. Each has a variable of its own, so changing one never moves another.
 */
import { OPERATOR_EMAIL } from "../src/brand.ts";

/** The environment variable that holds the owner's email address. */
export const OWNER_EMAIL_VARIABLE = "ACCESS_OWNER_EMAIL";

/** The environment variable that holds the address the notification policies write to. */
export const NOTIFICATION_EMAIL_VARIABLE = "CLOUDFLARE_NOTIFICATION_EMAIL";

/** The environment variable that holds the address the support mail is forwarded to. */
export const SUPPORT_FORWARD_EMAIL_VARIABLE = "SUPPORT_FORWARD_EMAIL";

/** An email address from the environment, or an error that names the variable. The value itself is never part of a message. */
const requireEmail = (variable: string, value: string | undefined, what: string): string => {
    const email = value?.trim();

    if (email === undefined || email === "") {
        throw new Error(`${variable} is not set. ${what} The address is kept out of the repository: export ${variable} before \`pnpm infra:plan\` or \`pnpm infra:deploy\`.`);
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
        throw new Error(`${variable} is set but is not an email address.`);
    }

    return email;
};

/** The address the notification policies write to, or an error that names the variable. */
export const notificationEmail = (value: string | undefined): string => requireEmail(NOTIFICATION_EMAIL_VARIABLE, value, "The notification policies of alchemy.run.ts write to one address.");

/** The address the support mail is forwarded to, or an error that names the variable. */
export const supportForwardEmail = (value: string | undefined): string => requireEmail(SUPPORT_FORWARD_EMAIL_VARIABLE, value, "The mail rule of alchemy.run.ts forwards the support address to it.");

/** The email address of the owner, or an error that names the variable. The value itself is never part of a message. */
export const ownerEmail = (value: string | undefined): string => {
    const email = value?.trim();

    if (email === undefined || email === "") {
        throw new Error(
            `${OWNER_EMAIL_VARIABLE} is not set. The Access policies of alchemy.run.ts allow the owner by email address, and the address is kept out of the repository: export ${OWNER_EMAIL_VARIABLE} before \`pnpm infra:plan\` or \`pnpm infra:deploy\` (in the deploy workflow it is the secret ${OWNER_EMAIL_VARIABLE} of the production environment).`,
        );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
        throw new Error(`${OWNER_EMAIL_VARIABLE} is set but is not an email address.`);
    }

    return email;
};

/**
 * The policy of "Lanthari Studio": the owner by email, or anyone who signed in with the Cloudflare
 * identity provider (restricted to the account's members in the dashboard). The application owns its copy (an inline policy, precedence 1);
 * the session time is the application's, not the policy's.
 */
// The id is generic because the program passes an Alchemy output (a value known only once the login method is looked up), the test a string.
export const ownerPolicy = <Id>(email: string, cloudflareIdentityProviderId: Id) =>
    ({
        decision: "allow",
        include: [{ email: { email } }, { loginMethod: { id: cloudflareIdentityProviderId } }],
        name: "Owner",
        precedence: 1,
    }) as const;

/**
 * The Access application, by `domain`: Alchemy finds an existing application by it (the applications carry no marker), so a domain
 * that differs from the live one would create a second application with a new audience tag. It is `self_hosted`. The site itself
 * (`lanthari.de`) is gated by an application of its own, with two bypasses in front of the scheduler and the health path, all made by hand: they
 * are not declared, so that they can be taken off by hand at the launch (the test keeps them out of this list). Not declared, so left
 * as they are: `allowedIdps` (empty live: every identity provider of the account), `autoRedirectToIdentity`, `appLauncherVisible`, CORS.
 */
export const accessApplications = [
    // Its audience tag is `ACCESS_AUD` in `apps/studio/wrangler.jsonc`.
    { domain: "studio.lanthari.de", key: "Studio", name: "Lanthari Studio", policy: "owner", sessionDuration: "12h" },
] as const;

/**
 * The Turnstile widget behind `VITE_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`. Alchemy adopts a widget by its exact `name` and creates a new
 * one (new site key, new secret) when no widget has it, so the name must stay exactly the live one. `region` cannot change: a different
 * live region would replace the widget. `botFightMode`, `clearanceLevel`, `ephemeralId` and `offlabel` are left out on purpose: not declared
 * means not compared and not changed.
 */
export const turnstileWidget = {
    domains: ["lanthari.de"],
    mode: "managed",
    name: "Lanthari production",
    region: "world",
} as const;

/** The zone the settings, the record and the mail rule belong to. Looked up by name, so no zone id is written down. */
export const ZONE_NAME = "lanthari.de";

/**
 * The zone's security settings, as set on 2026-12-19 (before: Always Use HTTPS off, minimum TLS 1.0, no HSTS). A zone setting always exists, so Alchemy
 * never creates or deletes one: it patches the setting when the live value differs, and a destroy would put the value back that the setting had
 * when Alchemy first saw it. The three are retained. HSTS is one year, without subdomains and without preload: the apex, `www` and `studio.lanthari.de`
 * all answer over HTTPS (checked 2026-12-29; `tm.lanthari.de` has no DNS record), so a long max-age is safe without including subdomains. The value
 * is written the way the provider reads it back (camelCase, `strictTransportSecurity`), not as the API names it: the provider patches a setting
 * whenever its read-back differs from the declared value, and a body in the API's own spelling is not the shape its client encodes.
 */
export const zoneSettings = [
    { key: "AlwaysUseHttps", settingId: "always_use_https", value: "on" },
    { key: "MinTlsVersion", settingId: "min_tls_version", value: "1.2" },
    {
        key: "Hsts",
        settingId: "security_header",
        value: { strictTransportSecurity: { enabled: true, includeSubdomains: false, maxAge: 31_536_000, nosniff: false, preload: false } },
    },
] as const;

/**
 * The DMARC policy of the zone: the apex sends no mail (system mail is sent from `tm.lanthari.de`, which has its own record), so every mail that
 * claims the apex is rejected, with strict alignment. Alchemy finds a record by its name, its type AND its exact content (a record
 * with other content is left alone and a second one is created beside it), so the content is the live text with the quotation marks the API stores. Add `rua=` once a mailbox is ready for the aggregate reports.
 */
export const dmarcRecord = {
    comment: "The apex sends no mail; system mail is sent from tm.lanthari.de, which has its own record",
    content: '"v=DMARC1; p=reject; adkim=s; aspf=s"',
    name: "_dmarc.lanthari.de",
    ttl: 3600,
    type: "TXT",
} as const;

/**
 * The notification policies made on 2026-12-19, by their exact live names: Alchemy adopts a policy by its name and creates a second one when the name
 * differs. They write to `notificationEmail`. The budget alert of the account (made by Cloudflare) is not declared: it is not ours. A second one, made by
 * hand with the same thresholds and recipient, was deleted on 2026-12-19.
 */
export const notificationPolicies = [
    {
        alertType: "incident_alert",
        description: "Cloudflare reports an incident that can affect lanthari.de.",
        filters: { incidentImpact: ["INCIDENT_IMPACT_MINOR", "INCIDENT_IMPACT_MAJOR", "INCIDENT_IMPACT_CRITICAL"] },
        key: "NotifyIncident",
        name: "Cloudflare incident (minor or worse)",
    },
    {
        alertType: "universal_ssl_event_type",
        description: "Issuance, renewal, validation or expiry of the lanthari.de certificate.",
        key: "NotifyUniversalSsl",
        name: "Certificate events (Universal SSL)",
    },
    {
        alertType: "workers_observability_issue_detected",
        description: "Workers Observability detected a new issue on the Worker.",
        key: "NotifyWorkerIssue",
        name: "Worker: new issue detected",
    },
] as const;

/**
 * The mail rule of the support address (`OPERATOR_EMAIL` of `src/brand.ts`, which the legal pages print) is forwarded to the address of `supportForwardEmail`, which
 * has to be a verified destination of the account. Alchemy finds an existing rule by its matcher. The rule is declared, the destination address is only
 * looked up: its verification and its removal stay with the account. Email Routing itself, the catch-all (off: nothing else is forwarded) and the
 * records it manages are not declared.
 */
export const supportRoute = {
    matcher: { field: "to", type: "literal", value: OPERATOR_EMAIL },
    name: "support",
    priority: 0,
} as const;
