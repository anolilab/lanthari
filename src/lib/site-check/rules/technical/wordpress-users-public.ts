import type { HttpScan } from "@/lib/site-check/http-types";
import { wordpressGap } from "@/lib/site-check/rules/technical/wordpress";
import { incompleteFor, notTestedResult, pagesWithRole } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * T04, first part: the WordPress user list is public and names accounts. Only the number of accounts is returned,
 * never a name. The rule runs only when the scan detects WordPress.
 */

const hasSlug = (entry: unknown): boolean =>
    typeof entry === "object" && entry !== null && Object.entries(entry).some(([key, value]) => key === "slug" && typeof value === "string");

/** The number of entries in a user list that carry a `slug`, or 0 when the body is not such a list. */
const countAccounts = (body: string): number => {
    try {
        const list: unknown = JSON.parse(body);

        return Array.isArray(list) ? list.filter((entry: unknown) => hasSlug(entry)).length : 0;
    } catch {
        return 0;
    }
};

const wordpressUsersPublic: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "WordPress REST API documentation on the users endpoint",
            referenceDe: "Dokumentation der WordPress-REST-API zum Endpunkt für Nutzer",
        },
    ],
    evaluate: (scan) => {
        const gap = wordpressGap(scan);

        if (gap) {
            return [gap];
        }

        const missed = incompleteFor(scan, ["wordpress-users"]);

        if (missed.length > 0) {
            return [notTestedResult([missed[0]?.url ?? scan.origin], missed[0]?.reason ?? "unknown")];
        }

        return pagesWithRole(scan, "wordpress-users").flatMap((page) => {
            const count = page.status === 200 && !page.truncated ? countAccounts(page.body) : 0;

            return count > 0 ? [{ state: "found" as const, values: { count, url: page.finalUrl } }] : [];
        });
    },
    fix: {
        change: {
            de: "Den Zugriff auf die Nutzerliste der REST-Schnittstelle für nicht angemeldete Besucher sperren, mit einem Sicherheits-Plugin oder einer Regel am Webserver.",
            en: "Block access to the user list of the REST API for visitors who are not logged in, with a security plugin or a rule on the web server.",
        },
        location: "server",
        verify: {
            de: "Der Aufruf der genannten Adresse ohne Anmeldung liefert keine Liste von Konten mehr, sondern 401, 403 oder 404.",
            en: "Requesting the address without logging in no longer returns a list of accounts but 401, 403 or 404.",
        },
    },
    group: "technical",
    id: "technical-wordpress-users-public",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Nutzerliste unter `{url}` ist öffentlich und nennt {count} Konten mit Kennung. Die Kennung ist oft der Anmeldename.",
            recommendation:
                "Den Zugriff auf die Nutzerliste für nicht angemeldete Besucher sperren, mit einem Sicherheits-Plugin oder einer Regel am Webserver.",
            title: "Die WordPress-Nutzerliste ist öffentlich",
        },
        en: {
            observation: "The user list at `{url}` is public and names {count} accounts with an identifier. The identifier is often the login name.",
            recommendation: "Block access to the user list for visitors who are not logged in, with a security plugin or a rule on the web server.",
            title: "The WordPress user list is public",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-basics",
};

export default wordpressUsersPublic;
