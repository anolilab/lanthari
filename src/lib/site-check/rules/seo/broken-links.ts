import type { BrokenLink, HttpScan } from "@/lib/site-check/http-types";
import linksAddress from "@/lib/site-check/links/marker";
import { truncateQuote } from "@/lib/site-check/message";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A page links to addresses that lead nowhere: 404, 410 or a server error, a name that does not exist, an invalid certificate, a
 * circle of redirects, or (on the site itself) no answer in time. One result for each page, which lists the targets. Only a service run
 * asks for the links (`links/check.server.ts`). The result belongs to the page's links address, so a check that read the page but
 * did not finish its links leaves the finding as it was. The targets are named in plain text, not as code spans, so the finding keeps
 * its anchor when the set of broken targets of the page changes.
 */

const MAX_NAMED = 3;

/** What went wrong, as a short token that is the same in both languages: the status, or `DNS`, `TLS`, `loop`, `timeout`. */
const tokenOf = (link: BrokenLink): string => {
    if (link.problem === "status") {
        return String(link.status ?? "");
    }

    return link.problem === "dns" || link.problem === "tls" ? link.problem.toUpperCase() : link.problem;
};

const namedTargets = (links: ReadonlyArray<BrokenLink>): string =>
    truncateQuote(
        `${links
            .slice(0, MAX_NAMED)
            .map((link) => `${link.url} (${tokenOf(link)})`)
            .join(", ")}${links.length > MAX_NAMED ? " …" : ""}`,
        400,
    );

const brokenLinks: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "A link that leads nowhere costs visitors and search engines time",
            referenceDe: "Ein Link, der ins Leere führt, kostet Besucher und Suchmaschinen Zeit",
        },
    ],
    evaluate: (scan) =>
        (scan.linkCheck?.pages ?? [])
            .filter((entry) => entry.broken.length > 0)
            .map((entry): RuleResult => {
                const internal = entry.broken.filter((link) => link.isInternal);

                return {
                    page: linksAddress(entry.page),
                    severity: internal.length > 0 ? "medium" : "low",
                    state: "found",
                    values: {
                        count: entry.broken.length,
                        external: entry.broken.length - internal.length,
                        internal: internal.length,
                        targets: namedTargets([...internal, ...entry.broken.filter((link) => !link.isInternal)]),
                        url: entry.page,
                    },
                };
            }),
    fix: {
        change: {
            de: "Jeden genannten Link auf die Seite ändern, die heute dort steht, oder entfernen. Bei Seiten dieser Website, die es nicht mehr gibt, eine Weiterleitung (301) auf die neue Adresse einrichten.",
            en: "Change each named link to the page that is there today, or remove it. For pages of this site that no longer exist, set up a redirect (301) to the new address.",
        },
        location: "content",
        verify: {
            de: "Jede genannte Adresse liefert beim Abruf (etwa mit `curl -I`) einen Status unter 400, nach höchstens einer Weiterleitung.",
            en: "Each named address returns a status below 400 when requested (for example with `curl -I`), after at most one redirect.",
        },
    },
    group: "seo",
    id: "seo-broken-links",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Seite `{url}` enthält {count} Links, die ins Leere führen ({internal} zu dieser Website, {external} zu anderen Websites): {targets}. In Klammern steht der Status oder die Art des Fehlers.",
            recommendation: "Die Links ändern oder entfernen. Fehlt eine Seite dieser Website, eine Weiterleitung auf die neue Adresse einrichten.",
            title: "Eine Seite enthält Links, die nicht funktionieren",
        },
        en: {
            observation:
                "The page `{url}` has {count} links that lead nowhere ({internal} to this site, {external} to other sites): {targets}. The status or the kind of error is in brackets.",
            recommendation: "Change or remove the links. If a page of this site is missing, set up a redirect to the new address.",
            title: "A page has links that do not work",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "seo-links",
};

export default brokenLinks;
