import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { wordpressGap } from "@/lib/site-check/rules/technical/wordpress";
import { parsedBody } from "@/lib/site-check/scan/html";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** T04, second part: asset URLs carry a pre-release version such as `ver=6.9-RC1`. The rule runs only when the scan detects WordPress. */

const NON_LETTERS = /[^a-z]+/;
const PRE_RELEASE = new Set(["alpha", "beta", "rc"]);

const isPreRelease = (version: string): boolean =>
    version
        .toLowerCase()
        .split(NON_LETTERS)
        .some((part) => PRE_RELEASE.has(part));

const wordpressVersionInAssets: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "WordPress documentation on version strings in asset URLs",
            referenceDe: "WordPress-Dokumentation zu Versionsangaben in den Adressen von Dateien",
        },
    ],
    evaluate: (scan) => {
        const gap = wordpressGap(scan);

        if (gap) {
            return [gap];
        }

        return checkPages(scan, (page) => {
            const { resources } = parsedBody(page);
            const versions = resources
                .filter((resource) => URL.canParse(resource, page.finalUrl))
                .map((resource) => new URL(resource, page.finalUrl).searchParams.get("ver") ?? "")
                .filter((version) => isPreRelease(version));

            return versions.length > 0 ? { count: versions.length, url: page.finalUrl, version: truncateQuote(versions[0] ?? "") } : undefined;
        });
    },
    fix: {
        change: {
            de: "WordPress, Theme und Plugins auf eine Release-Version aktualisieren, sodass die Adressen der Dateien im HTML keine Vorabversion mehr im Parameter `ver` tragen.",
            en: "Update WordPress, theme and plugins to a release version so the file addresses in the HTML no longer carry a pre-release version in the `ver` parameter.",
        },
        location: "content",
        verify: {
            de: "Im Quelltext der Seite enthält keine `<script src>`- oder `<link href>`-Adresse ein `ver` mit `alpha`, `beta` oder `rc`.",
            en: "In the page source, no `<script src>` or `<link href>` address contains a `ver` with `alpha`, `beta` or `rc`.",
        },
    },
    group: "technical",
    id: "technical-wordpress-version-in-assets",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` lädt {count} Dateien mit einer Vorabversion in der Adresse, zum Beispiel `ver={version}`.",
            recommendation: "Auf eine Release-Version von WordPress, Theme und Plugins aktualisieren. Vorabversionen gehören nicht in den Betrieb.",
            title: "Dateiadressen verraten eine Vorabversion von WordPress",
        },
        en: {
            observation: "`{url}` loads {count} files with a pre-release version in the address, for example `ver={version}`.",
            recommendation: "Update to a release version of WordPress, theme and plugins. Pre-release versions do not belong in production.",
            title: "File addresses reveal a pre-release version of WordPress",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default wordpressVersionInAssets;
