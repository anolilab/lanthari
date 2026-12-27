import type { HttpScan } from "@/lib/site-check/http-types";
import { GONE, probeOf, reasonOfStatus } from "@/lib/site-check/rules/seo/probe-gap";
import { declaresIcon } from "@/lib/site-check/scan/icon";
import { notTestedResult, startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The site has no favicon: the start page names no icon and `/favicon.ico` is not an image. A page that answers 200 with HTML is
 * not an icon (a site that shows its error page with a 200). An icon named in a `<link>` is not requested: a `data:` address or one
 * on another host counts as present.
 */

const faviconMissing: RuleDefinition<HttpScan> = {
    basis: [{ kind: "guidance", reference: "Search engine documentation on favicons", referenceDe: "Dokumentation der Suchmaschinen zu Favicons" }],
    evaluate: (scan) => {
        const start = startPage(scan);

        if (start !== undefined && start.status === 200 && declaresIcon(start)) {
            return [];
        }

        // A start page cut at the size limit may hold the icon link after the cut.
        if (start?.truncated === true) {
            return [notTestedResult([start.finalUrl], "truncated")];
        }

        const probe = probeOf(scan, "favicon");

        if (probe.state === "none") {
            return probe.result === undefined ? [] : [probe.result];
        }

        const { page } = probe;
        const isHtml = (page.headers["content-type"] ?? "").includes("html");

        if (GONE.has(page.status) || (page.status === 200 && isHtml)) {
            return [{ state: "found", values: { url: page.url } }];
        }

        return page.status === 200 ? [] : [notTestedResult([page.url], reasonOfStatus(page.status))];
    },
    fix: {
        change: {
            de: "Ein Favicon im Wurzelverzeichnis unter `/favicon.ico` ablegen oder im `<head>` mit einem `<link>`-Element mit `rel=icon` auf eine Bilddatei verweisen.",
            en: 'Put a favicon at `/favicon.ico` in the root, or point to an image file with `<link rel="icon">` in the `<head>`.',
        },
        examples: [{ code: '<link rel="icon" href="/favicon.svg" type="image/svg+xml">', language: "html" }],
        location: "html",
        verify: {
            de: "Im Quelltext der Startseite steht ein `<link rel=icon>` mit einer Adresse, die ein Bild liefert, oder `/favicon.ico` liefert ein Bild.",
            en: 'The source of the start page has a `<link rel="icon">` whose address serves an image, or `/favicon.ico` serves an image.',
        },
    },
    group: "seo",
    id: "seo-favicon-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Startseite nennt kein Favicon, und `{url}` liefert kein Bild. Im Browsertab und in Lesezeichen erscheint dann ein Platzhalter.",
            recommendation: "Ein Favicon bereitstellen, entweder unter `/favicon.ico` oder über ein `<link>`-Element mit `rel=icon` im `<head>`.",
            title: "Die Website hat kein Favicon",
        },
        en: {
            observation: "The start page names no favicon, and `{url}` does not serve an image. Browser tabs and bookmarks then show a placeholder.",
            recommendation: 'Provide a favicon, either at `/favicon.ico` or with `<link rel="icon">` in the `<head>`.',
            title: "The site has no favicon",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default faviconMissing;
