import type { HttpScan } from "@/lib/site-check/http-types";
import { isOutdated, parseAddress } from "@/lib/site-check/rules/technical/libraries";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import { parsedBody } from "@/lib/site-check/scan/html";
import type { RuleDefinition } from "@/lib/site-check/types";
import { advisoriesOf, ADVISORY_DATABASE, cleanVersionAfter } from "@/lib/site-check/vendors/library-advisories";

/**
 * An old version of a well-known front-end library on the start page: the one the running page states, which also finds a
 * bundled library, and the one the address of a script or stylesheet names, which also works without a browser. A
 * maintenance hint: the version is old enough to have known security fixes missing, but whether the page is exposed
 * depends on how the library is used. One finding per library and version on the page.
 */

const MAX_NAMED = 50;
const MAX_ADVISORIES_NAMED = 3;

/** What the database says about the version, as the sentences that follow the observation, or nothing when no advisory names it. */
const advisoryNotes = (library: string, version: string): { advisoriesDe: string; advisoriesEn: string } => {
    const advisories = advisoriesOf(library, version);

    if (advisories.length === 0) {
        return { advisoriesDe: "", advisoriesEn: "" };
    }

    const isOne = advisories.length === 1;
    const hasMore = advisories.length > MAX_ADVISORIES_NAMED;
    const named = advisories
        .slice(0, MAX_ADVISORIES_NAMED)
        .map((advisory) => advisory.id)
        .join(", ");
    const clean = cleanVersionAfter(library, version);

    return {
        advisoriesDe: [
            isOne
                ? ` Zu dieser Version ist eine Sicherheitslücke veröffentlicht: ${named}.`
                : ` Zu dieser Version sind ${String(advisories.length)} Sicherheitslücken veröffentlicht${hasMore ? ", darunter" : ":"} ${named}.`,
            clean === undefined
                ? "Eine Version ohne veröffentlichte Lücke nennt die Datenbank nicht."
                : `Behoben ${isOne ? "ist sie" : "sind sie"} in Version ${clean}.`,
            `Ob die Seite angreifbar ist, hängt davon ab, wie sie die Bibliothek nutzt. Quelle: ${ADVISORY_DATABASE.name} (${ADVISORY_DATABASE.licence}), Stand ${ADVISORY_DATABASE.readOn}.`,
        ].join(" "),
        advisoriesEn: [
            isOne
                ? ` One vulnerability is published for this version: ${named}.`
                : ` ${String(advisories.length)} vulnerabilities are published for this version${hasMore ? ", among them" : ":"} ${named}.`,
            clean === undefined ? "The database names no version without a published vulnerability." : `Version ${clean} fixes ${isOne ? "it" : "them"}.`,
            `Whether the page is exposed depends on how it uses the library. Source: ${ADVISORY_DATABASE.name} (${ADVISORY_DATABASE.licence}), as of ${ADVISORY_DATABASE.readOn}.`,
        ].join(" "),
    };
};

const outdatedLibraries: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-29",
            reference: "jQuery 3.5.0 release notes (security fixes)",
            referenceDe: "jQuery 3.5.0, Versionshinweise (Sicherheitskorrekturen)",
            url: "https://blog.jquery.com/2020/04/10/jquery-3-5-0-released/",
        },
        {
            kind: "guidance",
            readOn: "2026-12-29",
            reference: "Bootstrap 4.3.1 and 3.4.1 release notes (security fixes)",
            referenceDe: "Bootstrap 4.3.1 und 3.4.1, Versionshinweise (Sicherheitskorrekturen)",
            url: "https://github.com/twbs/bootstrap/releases/tag/v4.3.1",
        },
        {
            kind: "guidance",
            readOn: "2026-12-29",
            reference: "AngularJS version support status (support ended January 2022)",
            referenceDe: "AngularJS, Stand der Unterstützung (Ende im Januar 2022)",
            url: "https://docs.angularjs.org/misc/version-support-status",
        },
        {
            kind: "guidance",
            readOn: ADVISORY_DATABASE.readOn,
            reference: "GitHub Advisory Database, read through OSV.dev",
            referenceDe: "GitHub Advisory Database, gelesen über OSV.dev",
            url: "https://github.com/advisories",
        },
    ],
    evaluate: (scan) =>
        withStartPage(
            scan,
            (start) => {
                const seen = new Map<string, { library: string; version: string }>();
                const stated = scan.browserLibraries?.page === start.finalUrl ? scan.browserLibraries.items : [];
                const measured = new Set(stated.map((item) => item.library));

                for (const item of stated) {
                    if (isOutdated(item.library, item.version)) {
                        seen.set(`${item.library}\u0000${item.version}`, item);
                    }
                }

                for (const entry of parsedBody(start)
                    .subresources.filter((item) => item.kind === "script" || item.kind === "stylesheet")
                    .slice(0, MAX_NAMED)) {
                    const found = parseAddress(entry.url, start.finalUrl, measured);

                    // An address can shorten the version (`jquery-3.4.js` is 3.4.1): the same copy is named once, as the page states it.
                    if (found !== undefined && !stated.some((item) => item.library === found.library && item.version.startsWith(`${found.version}.`))) {
                        seen.set(`${found.library}\u0000${found.version}`, found);
                    }
                }

                return [...seen.values()].map(({ library, version }) => ({
                    page: start.finalUrl,
                    state: "found" as const,
                    values: { ...advisoryNotes(library, version), library, url: start.finalUrl, version },
                }));
            },
            { needsHtml: true },
        ),
    fix: {
        change: {
            de: "Die genannte Bibliothek auf die aktuelle Version aktualisieren und die Datei vom eigenen Server oder einem gepflegten Paket-CDN laden. Danach die Seiten im Browser prüfen, weil neuere Versionen einzelne Funktionen verändert haben können.",
            en: "Update the named library to the current version and load the file from your own server or a maintained package CDN. Check the pages in a browser afterwards, because newer versions may have changed individual functions.",
        },
        examples: [{ code: '<script src="/js/jquery-3.7.1.min.js"></script>', language: "html" }],
        location: "content",
        verify: {
            de: "Die Startseite lädt die genannte Bibliothek nicht mehr in einer älteren Version, auch nicht in einem gebündelten Skript.",
            en: "The start page no longer loads an older version of the named library, not in a bundled script either.",
        },
    },
    group: "technical",
    id: "technical-outdated-library",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` lädt `{library}` in der Version {version}.{advisoriesDe}",
            recommendation: "Die Bibliothek auf die aktuelle Version aktualisieren und die Seiten danach im Browser prüfen.",
            title: "Die Seite lädt eine veraltete JavaScript-Bibliothek",
        },
        en: {
            observation: "`{url}` loads `{library}` version {version}.{advisoriesEn}",
            recommendation: "Update the library to the current version and check the pages in a browser afterwards.",
            title: "The page loads an outdated JavaScript library",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-libraries",
};

export default outdatedLibraries;
