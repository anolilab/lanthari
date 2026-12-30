import type { HttpScan } from "@/lib/site-check/http-types";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * T03, compression: the start page's HTML comes without `Content-Encoding` although the request offered gzip and Brotli.
 * Small documents are left out, because compressing them gains little.
 */

const MIN_BYTES = 1024;

const noCompression: RuleDefinition<HttpScan> = {
    basis: [{ kind: "convention", reference: "HTML is customarily served compressed", referenceDe: "HTML wird üblicherweise komprimiert ausgeliefert" }],
    evaluate: (scan) =>
        withStartPage(
            scan,
            (start) => {
                const bytes = new TextEncoder().encode(start.body).length;
                const sizeKb = Math.ceil(bytes / MIN_BYTES);
                const isCompressed = (start.headers["content-encoding"] ?? "").trim() !== "";

                return !isCompressed && bytes >= MIN_BYTES ? [{ state: "found", values: { sizeKb, url: start.finalUrl } }] : [];
            },
            { needsHtml: true },
        ),
    fix: {
        change: {
            de: "Am Webserver oder beim Hosting die Komprimierung für HTML mit gzip oder Brotli einschalten, sodass die Antwort einen `Content-Encoding`-Header trägt.",
            en: "On the web server or at the host, turn on gzip or Brotli compression for HTML so the response carries a `Content-Encoding` header.",
        },
        examples: [{ code: "Content-Encoding: br", language: "http" }],
        location: "server",
        verify: {
            de: "Eine Anfrage mit `Accept-Encoding: gzip, br` liefert eine Antwort mit `Content-Encoding: gzip` oder `Content-Encoding: br`.",
            en: "A request with `Accept-Encoding: gzip, br` returns a response with `Content-Encoding: gzip` or `Content-Encoding: br`.",
        },
    },
    group: "technical",
    id: "technical-no-compression",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Startseite `{url}` mit {sizeKb} KB HTML kommt unkomprimiert an, obwohl die Anfrage gzip und Brotli angeboten hat.",
            recommendation: "Die Komprimierung (gzip oder Brotli) am Webserver oder beim Hosting einschalten.",
            title: "Die Startseite wird nicht komprimiert ausgeliefert",
        },
        en: {
            observation: "The start page `{url}` with {sizeKb} KB of HTML arrives uncompressed although the request offered gzip and Brotli.",
            recommendation: "Turn on compression (gzip or Brotli) on the web server or at the host.",
            title: "The start page is not served compressed",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default noCompression;
