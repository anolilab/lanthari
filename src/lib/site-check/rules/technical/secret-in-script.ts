import type { HttpScan } from "@/lib/site-check/http-types";
import { scriptSecretsIn } from "@/lib/site-check/probe/secrets";
import { DSGVO_32 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import { isHtml, parsedBody } from "@/lib/site-check/scan/html";
import { notTestedResult, startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A credential-like pattern in delivered script text: a well-known key or token format (high) or a named assignment such
 * as `password: "…"` or `apiKey: "…"` with a non-placeholder value (medium). Only the script address, line and kind are
 * kept; the value is never stored or shown. Inline scripts are scanned without a request; external same-origin scripts
 * come from the script probe, so a check without the probe (the free check) reports only inline scripts.
 */

const primaryOf = (hits: ReadonlyArray<{ kind: string; line: number }>): { kind: string; line: number } =>
    [...hits].sort((first, second) => first.line - second.line)[0] ?? { kind: "generic-secret", line: 1 };

const secretInScript: RuleDefinition<HttpScan> = {
    basis: [DSGVO_32],
    evaluate: (scan) => {
        const results: RuleResult[] = [];
        const probe = scan.scriptScan;
        const add = (url: string, hits: ReadonlyArray<{ kind: string; line: number }>, page?: string): void => {
            if (hits.length === 0) {
                return;
            }

            const primary = primaryOf(hits);

            results.push({
                ...(page === undefined ? {} : { page }),
                severity: hits.some((hit) => hit.kind !== "generic-secret") ? "high" : "medium",
                state: "found",
                values: { count: hits.length, kind: primary.kind, line: primary.line, url },
            });
        };

        if (probe !== undefined) {
            if ("reason" in probe) {
                results.push(notTestedResult([scan.origin], probe.reason));
            } else {
                for (const entry of probe.entries) {
                    if (entry.outcome === "not-tested") {
                        results.push(notTestedResult([entry.path], entry.reason ?? "error"));
                    } else {
                        add(entry.path, entry.secrets ?? []);
                    }
                }
            }
        }

        const start = startPage(scan);

        if (start !== undefined && start.status === 200 && isHtml(start) && start.truncated !== true) {
            const inline = parsedBody(start).inlineScripts.flatMap((text) => scriptSecretsIn(text));

            add(start.finalUrl, inline, start.finalUrl);
        }

        return results;
    },
    fix: {
        change: {
            de: "Den Wert aus dem ausgelieferten Skript entfernen und beim Anbieter widerrufen, weil er als bekannt gelten muss. Einen neuen Wert nur auf dem Server verwenden und Aufrufe über einen serverseitigen Vermittler mit geringen Rechten führen.",
            en: "Remove the value from the delivered script and revoke it with the provider, because it must be treated as known. Use a new value on the server only and route calls through a server-side proxy with least privilege.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Das genannte Skript und die übrigen ausgelieferten Dateien enthalten den Wert nicht mehr, und der alte Wert wird beim Anbieter abgewiesen.",
            en: "The named script and the other delivered files no longer contain the value, and the old value is refused by the provider.",
        },
    },
    group: "technical",
    id: "technical-secret-in-script",
    kind: "measured",
    messages: {
        de: {
            observation:
                "`{url}` enthält {count} Stellen mit einem Muster, das wie ein Zugangsdatum aussieht, zuerst in Zeile {line} (Muster `{kind}`). Die Prüfung erkennt nur bekannte Formate und zeigt, speichert und protokolliert den Wert nicht.",
            recommendation: "Den Wert beim Anbieter widerrufen und aus dem ausgelieferten Skript entfernen. Neue Zugangsdaten gehören auf den Server.",
            title: "Ein ausgeliefertes Skript enthält ein mögliches Zugangsdatum",
        },
        en: {
            observation:
                "`{url}` contains {count} places with a pattern that looks like a credential, first in line {line} (pattern `{kind}`). The check recognises only well-known formats and does not show, store or log the value.",
            recommendation: "Revoke the value with the provider and remove it from the delivered script. New credentials belong on the server.",
            title: "A delivered script contains a possible credential",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "technical-scripts",
};

export default secretInScript;
