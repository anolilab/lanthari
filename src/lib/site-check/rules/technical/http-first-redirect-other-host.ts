import type { HttpScan } from "@/lib/site-check/http-types";
import { chainHosts, redirectPages, withUnfinishedProbes } from "@/lib/site-check/rules/technical/redirects";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * T03, fourth part: a plain-HTTP address whose first redirect leaves the requested host. The first step should stay on
 * the host and upgrade to HTTPS there, because browsers apply HSTS per host and the original host never gets to send it.
 * Only hosts are returned, never page content.
 */

const httpFirstRedirectOtherHost: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "HSTS applies per host, so the first redirect stays on the requested host",
            referenceDe: "HSTS gilt je Host, deshalb bleibt die erste Weiterleitung auf dem angefragten Host",
        },
    ],
    evaluate: (scan) =>
        withUnfinishedProbes(
            scan,
            redirectPages(scan)
                .filter((page) => page.url.startsWith("http:"))
                .flatMap((page): RuleResult[] => {
                    const hosts = chainHosts(page);
                    const [requested = "", firstHop = requested] = hosts;

                    return firstHop === requested ? [] : [{ state: "found", values: { chain: hosts.join(" → "), firstHop, requested } }];
                }),
        ),
    fix: {
        change: {
            de: "Am Webserver oder beim Hosting die Weiterleitung von HTTP auf HTTPS so einrichten, dass der erste Schritt auf demselben Host bleibt. Weiterleitungen auf einen anderen Host folgen erst danach.",
            en: "On the web server or at the host, set up the HTTP to HTTPS redirect so the first step stays on the same host. Redirects to another host come only after that.",
        },
        examples: [{ code: "HTTP/1.1 301 Moved Permanently\nLocation: https://example.com/", language: "http" }],
        location: "server",
        verify: {
            de: "Eine Anfrage an die Adresse ohne HTTPS (etwa mit `curl -I`) liefert 301 mit einem `Location`-Header auf denselben Host mit `https:`.",
            en: "A request to the address without HTTPS (for example with `curl -I`) returns 301 with a `Location` header pointing to the same host with `https:`.",
        },
    },
    group: "technical",
    id: "technical-http-first-redirect-other-host",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Adresse `{requested}` ohne HTTPS leitet im ersten Schritt auf einen anderen Host weiter, nämlich auf `{firstHop}`. Die Kette der Hosts lautet `{chain}`.",
            recommendation:
                "Den ersten Schritt auf demselben Host auf HTTPS umstellen und erst danach weiterleiten. So kann der ursprüngliche Host HSTS senden, und Browser merken sich HTTPS für ihn.",
            title: "Die erste Weiterleitung verlässt den angefragten Host",
        },
        en: {
            observation:
                "The address `{requested}` without HTTPS redirects in its first step to another host, namely `{firstHop}`. The chain of hosts is `{chain}`.",
            recommendation:
                "Upgrade to HTTPS on the same host in the first step and redirect only after that. The original host can then send HSTS, and browsers remember HTTPS for it.",
            title: "The first redirect leaves the requested host",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-basics",
};

export default httpFirstRedirectOtherHost;
