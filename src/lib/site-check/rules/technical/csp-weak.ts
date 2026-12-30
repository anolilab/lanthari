import type { HttpScan } from "@/lib/site-check/http-types";
import { cspPolicies, problemsOf } from "@/lib/site-check/rules/technical/csp";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A Content-Security-Policy that is only report-only, that leaves scripts unrestricted, or that allows inline scripts,
 * eval or every source for scripts. A missing policy is the security-headers rule's topic; this rule only judges a
 * policy that is sent.
 */

const cspWeak: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-29",
            reference: "W3C Content Security Policy Level 3",
            referenceDe: "W3C Content Security Policy Level 3",
            url: "https://www.w3.org/TR/CSP3/",
        },
    ],
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const policies = cspPolicies(start.headers["content-security-policy"], start.headers["content-security-policy-report-only"]);
            const enforcing = policies.find((policy) => !policy.isReportOnly);
            const reportOnly = policies.find((policy) => policy.isReportOnly);
            const problems = enforcing === undefined ? (reportOnly === undefined ? [] : ["report-only"]) : problemsOf(enforcing);

            if (problems.length === 0) {
                return [];
            }

            return [{ page: start.finalUrl, state: "found", values: { problems: problems.join(", "), url: start.finalUrl } }];
        }),
    fix: {
        change: {
            de: "Die Content-Security-Policy als erzwingenden Header `Content-Security-Policy` senden, nicht nur als `Content-Security-Policy-Report-Only`. Ohne `'unsafe-inline'` und `'unsafe-eval'` in `script-src` auskommen und Inline-Skripte über Nonces oder Hashes erlauben. Zuerst beobachten, dann erzwingen.",
            en: "Send the Content-Security-Policy as the enforcing `Content-Security-Policy` header, not only as `Content-Security-Policy-Report-Only`. Avoid `'unsafe-inline'` and `'unsafe-eval'` in `script-src` and allow inline scripts through nonces or hashes. Observe first, then enforce.",
        },
        examples: [{ code: "Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-…'", language: "http" }],
        location: "server",
        verify: {
            de: "Die Antwort der Startseite enthält den Header `Content-Security-Policy` ohne `'unsafe-inline'`, `'unsafe-eval'` und `*` in `script-src` und ohne `script-src` nur als Report-Only.",
            en: "The start page response carries the `Content-Security-Policy` header without `'unsafe-inline'`, `'unsafe-eval'` or `*` in `script-src` and not only as a report-only policy.",
        },
    },
    group: "technical",
    id: "technical-csp-weak",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Content-Security-Policy von `{url}` ist schwach oder nicht durchsetzend: {problems}.",
            recommendation: "Die Richtlinie als erzwingenden Header senden und Inline-Skripte, eval und beliebige Quellen in `script-src` einschränken.",
            title: "Die Content-Security-Policy lässt Lücken offen",
        },
        en: {
            observation: "The Content-Security-Policy of `{url}` is weak or not enforced: {problems}.",
            recommendation: "Send the policy as an enforcing header and restrict inline scripts, eval and arbitrary sources in `script-src`.",
            title: "The Content-Security-Policy leaves gaps open",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-hardening",
};

export default cspWeak;
