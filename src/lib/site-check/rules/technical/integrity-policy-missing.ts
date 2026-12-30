import type { HttpScan } from "@/lib/site-check/http-types";
import { INTEGRITY_BASIS } from "@/lib/site-check/rules/technical/integrity-policy";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The start page sends neither `Integrity-Policy` nor `Integrity-Policy-Report-Only`. This is an owner decision, not a
 * weakness: the header only helps when scripts and styles from other hosts carry an `integrity` attribute. A page that
 * sends only the report-only form is already testing the header and stays silent.
 */

const integrityPolicyMissing: RuleDefinition<HttpScan> = {
    basis: INTEGRITY_BASIS,
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const isSendsPolicy = ["integrity-policy", "integrity-policy-report-only"].some((name) => (start.headers[name] ?? "").trim() !== "");

            return isSendsPolicy ? [] : [{ state: "found", values: { url: start.finalUrl } }];
        }),
    fix: {
        change: {
            de: "Die Betreiber entscheiden, ob der Header zur Seite passt. Wer ihn einsetzen will, setzt in der Antwort der Startseite zuerst `Integrity-Policy-Report-Only` und wertet die Meldungen aus, bevor `Integrity-Policy` gesetzt wird, weil die Richtlinie jedes Skript ohne `integrity`-Angabe ablehnt.",
            en: "The owners decide whether the header suits the site. Anyone who wants it first sets `Integrity-Policy-Report-Only` in the start page response and reads the reports before setting `Integrity-Policy`, because the policy refuses every script without an `integrity` value.",
        },
        examples: [{ code: "Integrity-Policy-Report-Only: blocked-destinations=(script), endpoints=(default)", language: "http" }],
        location: "server",
        verify: {
            de: "Die Antwort der Startseite enthält `Integrity-Policy-Report-Only` oder `Integrity-Policy`, und Skripte tragen ein `integrity`-Attribut.",
            en: "The start page response carries `Integrity-Policy-Report-Only` or `Integrity-Policy`, and scripts carry an `integrity` attribute.",
        },
    },
    group: "technical",
    id: "technical-integrity-policy-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Startseite `{url}` sendet weder `Integrity-Policy` noch `Integrity-Policy-Report-Only`. Das ist die Form, die Verstöße nur meldet und nichts blockiert. Der Header zwingt den Browser, Skripte oder Stile ohne Prüfsumme abzulehnen. Er hilft nur, wenn Skripte und Stile von anderen Hosts ein `integrity`-Attribut tragen. Dass er fehlt, ist für sich keine Sicherheitslücke. Nicht alle Browser unterstützen ihn.",
            recommendation:
                "Ob der Header zur Seite passt, entscheiden die Betreiber. Wer ihn einsetzen will, beginnt mit `Integrity-Policy-Report-Only` und `blocked-destinations=(script)` und wertet die Meldungen aus, denn die Richtlinie lehnt jedes Skript ohne `integrity`-Angabe ab, auch das vom eigenen Host.",
            title: "Kein Integrity-Policy-Header gesetzt",
        },
        en: {
            observation:
                "The start page `{url}` sends neither `Integrity-Policy` nor `Integrity-Policy-Report-Only`. The latter is the form that only reports violations and blocks nothing. The header makes the browser refuse scripts or styles without integrity metadata. It only helps when scripts and styles from other hosts carry an `integrity` attribute. A missing header is not a vulnerability by itself. Not every browser supports it.",
            recommendation:
                "Whether the header suits the site is the owners' decision. Anyone who wants it starts with `Integrity-Policy-Report-Only` and `blocked-destinations=(script)` and reads the reports, because the policy refuses every script without an `integrity` value, including one from the site's own host.",
            title: "No Integrity-Policy header is set",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default integrityPolicyMissing;
