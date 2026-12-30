import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

describe("statements on the legal pages that the code decides", () => {
    it("names the length the service cuts the snippet of a location to", () => {
        const cut = /const MAX_LOCATION_TEXT = (\d+);/.exec(read("../../lunora/lib/report.ts"))?.[1];

        expect(read("../../src/routes/privacy.tsx")).toContain(`bis zu ${String(cut)} Zeichen je Fundstelle`);
    });
});

describe("what the final legal pages may not carry", () => {
    const pages = ["accessibility", "dpa", "legal-notice", "privacy", "right-of-withdrawal", "scanning-terms", "security", "sub-processors", "terms"] as const;

    it("holds no slot for the operator and no promise to fill a fact in later", () => {
        for (const page of pages) {
            const text = read(`../../src/routes/${page}.tsx`);

            expect(text, page).not.toContain("[Betreiber");
            expect(text, page).not.toMatch(/steht hier, sobald|stehen hier, sobald/);
            expect(text, page).not.toMatch(/\[(?:__|URL\]|Betrag\]|TT\.MM)/);
        }
    });

    it("carries no draft notice on any legal page: the owner has accepted every text", () => {
        for (const page of pages) {
            expect(read(`../../src/routes/${page}.tsx`), page).toContain("draft={false}");
        }
    });

    it("shows the support address of brand.ts and no personal address", () => {
        for (const page of pages) {
            expect(read(`../../src/routes/${page}.tsx`), page).not.toMatch(/[\w.-]+@anolilab\.de/);
        }
    });
});

describe("the retention periods the privacy page states", () => {
    const privacy = read("../../src/routes/privacy.tsx");

    it("states the days a backup is kept as the bucket rule sets them", () => {
        const days = /const BACKUP_RETENTION_DAYS = (\d+);/.exec(read("../../alchemy.run.ts"))?.[1];

        expect(privacy).toContain(`nach ${String(days)} Tagen automatisch gelöscht`);
    });

    it("states how many versions of a legal text and how long a change line the checks keep", () => {
        const watch = read("../../lunora/lib/change-watch.ts");
        const states = /export const MAX_STATES = (\d+);/.exec(watch)?.[1];
        const lines = /export const MAX_DIFF_LINES = (\d+);/.exec(watch)?.[1];
        const line = /export const MAX_DIFF_LINE = (\d+);/.exec(watch)?.[1];

        expect(states).toBe("3");
        expect(privacy).toContain("die letzten drei Fassungen");
        expect(privacy).toContain(`bis zu ${String(lines)} Zeilen je Änderung, jede bis zu ${String(line)} Zeichen`);
    });
});

describe("the processing agreement", () => {
    const page = read("../../src/routes/dpa.tsx");

    it("exists as the route /dpa, carries no draft notice and is linked from the footer", () => {
        expect(page).toContain('createFileRoute("/dpa")');
        expect(page).toContain("draft={false}");
        expect(read("../../src/components/landing/site-footer.tsx")).toContain('to="/dpa"');
    });

    it("states the days a backup is kept as the bucket rule sets them", () => {
        const days = /const BACKUP_RETENTION_DAYS = (\d+);/.exec(read("../../alchemy.run.ts"))?.[1];

        expect(days).toBe("30");
        expect(page).toContain(`nach ${String(days)} Tagen automatisch gelöscht`);
        expect(page).toContain(`löscht die Sicherungen nach ${String(days)} Tagen`);
    });

    it("keeps the measures of the annex to what the code and the configuration say", () => {
        expect(read("../../lunora/schema.ts")).toContain('.jurisdiction("eu")');
        expect(read("../../wrangler.jsonc")).toContain('"redact_query_string": true');
        expect(read("../../wrangler.jsonc")).toContain('"workers_dev": false');
        expect(read("../../lunora/lib/secret-box.ts")).toContain("AES-256-GCM");
        expect(read("../../lunora/privacy.ts")).toContain("export const ERASED_TABLES");
        expect(read("../../../../src/lib/public-url/guard.ts")).toContain("createGuardedLookup");

        const alchemy = read("../../alchemy.run.ts");

        expect(alchemy.match(/jurisdiction: "eu"/g)?.length).toBe(3);
    });
});

describe("the retries of a failed alert in the annex of the processing agreement", () => {
    it("say how often the queue tries again, as its configuration sets it", () => {
        const retries = /maxRetries: (\d+),/.exec(read("../../lunora/queues.ts"))?.[1];

        expect(retries).toBe("3");
        expect(read("../../wrangler.jsonc")).toContain(`"max_retries": ${String(retries)}`);
        expect(read("../../src/routes/dpa.tsx")).toContain("bis zu dreimal wiederholt");
    });
});

describe("the traces of the Worker the legal pages name", () => {
    const wrangler = read("../../wrangler.jsonc");

    it("samples one request in ten for a trace, next to the logs that keep every request", () => {
        expect(wrangler).toContain('"traces": { "enabled": true, "head_sampling_rate": 0.1 }');
        expect(wrangler).toContain('"observability": { "enabled": true, "head_sampling_rate": 1, "redact_query_string": true,');
    });

    it("names the traces, their sample, their seven days and their location on the privacy page, the processing agreement and the sub-processor list", () => {
        const privacy = read("../../src/routes/privacy.tsx");

        expect(privacy).toContain("für etwa jede zehnte Anfrage einen Ablaufbericht (Trace) auf");
        expect(privacy).toContain("wird höchstens sieben Tage aufbewahrt");
        expect(privacy).toContain("Protokolle und Ablaufberichte sind nicht auf die EU beschränkt");
        expect(read("../../src/routes/dpa.tsx")).toContain("die Protokolle, die Ablaufberichte (Traces) und die Ausführung der Anwendung sind nicht auf die EU beschränkt");
        expect(read("../../src/routes/dpa.tsx")).toContain("Die Ablaufberichte (Workers Traces)");
        expect(read("../../src/routes/dpa.tsx")).toContain("Ob die Einstellung zum Suchteil auch dort wirkt, nennt die Dokumentation von Cloudflare nicht ausdrücklich.");
        expect(read("../../src/routes/sub-processors.tsx")).toContain("Protokolle und Ablaufberichte (Traces)");
    });
});

describe("the trial records the privacy page says are deleted", () => {
    it("states the 24 months the cleanup keeps them for", () => {
        const days = /export const TRIAL_RETENTION_DAYS = (\d+);/.exec(read("../../lunora/lib/trial.ts"))?.[1];

        expect(days).toBe("730");
        expect(read("../../src/routes/privacy.tsx")).toContain("werden 24 Monate nach dem Ende des Tests gelöscht");
    });
});

describe("the scanning terms state how the free check follows robots.txt, as the code does it", () => {
    const scanning = read("../../src/routes/scanning-terms.tsx");

    it("says the free check follows robots.txt on every page, the start page included, and that a closed start page or an erroring file means no free check", () => {
        expect(scanning).toContain("Die einmalige kostenlose Prüfung wendet die Regeln auf jede Seite an, die sie liest, auch auf die Startseite, die Navigation, die Rechtsseiten und die Seiten, die der Browser öffnet, und prüft jede Weiterleitung, bevor sie ihr folgt.");
        expect(scanning).toContain("Sperrt die robots.txt die Startseite, oder antwortet sie mit einem Serverfehler oder gar nicht, findet keine kostenlose Prüfung statt: Die Prüfung fragt dann nur die robots.txt ab, bei einer Startseite, die weiterleitet, auch den Status der Weiterleitungen, und liest keinen Seiteninhalt.");
        expect(scanning).toContain("bevor sie eine Seite der Website abruft und bevor sie einen Browser öffnet");
        expect(scanning).toContain("Leitet die Startseite erst danach auf eine Adresse um, die die robots.txt sperrt, fragt die Prüfung diese Adresse nie ab. Was sie bis dahin von der Startseite und im Browser gelesen hat, verwirft sie, ohne es zu speichern oder auszugeben");
        expect(scanning).toContain("oder antwortet die Datei mit einem Serverfehler oder gar nicht, findet keine kostenlose Prüfung Ihrer Website statt");
        expect(scanning).toContain("sperrt er die Startseite oder antwortet die Datei mit einem Serverfehler oder gar nicht, findet keine kostenlose Prüfung statt");
        expect(scanning).not.toContain("mit einem Fehler");
        expect(scanning).not.toContain("Die Prüfung liest dann nichts");
    });

    it("says that checks of a confirmed domain keep reading the start page, the navigation, the legal and the pinned pages", () => {
        expect(scanning).toContain("Prüfungen bestätigter Domains lesen die Startseite, die Navigation, die Rechtsseiten und die angehefteten Seiten trotzdem");
        expect(scanning).toContain("Die Startseite, die Navigation, die Rechtsseiten und die angehefteten Seiten liest die Prüfung dort weiter, weil der Betreiber die Domain bestätigt hat.");
        expect(scanning).not.toContain("weil der Inhaber der Prüfung der Website zugestimmt hat");
        expect(scanning).toContain("Bei Prüfungen einer bestätigten Domain werden immer die Startseite, bis zu 8 Seiten aus der Navigation, die Rechtsseiten und die angehefteten Seiten gelesen. Die einmalige kostenlose Prüfung hat keine angehefteten Seiten");
    });

    it("no longer says that those pages are read whatever robots.txt says, for every check", () => {
        expect(scanning).not.toContain("Für die Startseite, die Navigation, die Rechtsseiten und die angehefteten Seiten gelten sie nicht");
        expect(scanning).not.toContain("Die Startseite, die Navigation, die Rechtsseiten und die angehefteten Seiten liest sie trotzdem (siehe");
    });

    it("tells the visitor of a refused free check that no page content was stored or returned, also when the start page redirected late, in German and in English", () => {
        const page = read("../../src/components/pages/check-page.tsx");
        const english = read("../../src/locales/en/messages.po");

        expect(page.split("Von der Website wurde kein Seiteninhalt gespeichert oder ausgegeben.")).toHaveLength(3);
        expect(english.split("No page content of the website was stored or returned.")).toHaveLength(3);
        expect(page).not.toContain("Abgefragt wurde");
        expect(page).not.toContain("es wurde kein Seiteninhalt gelesen");
    });

    it("is true of the code: only the route of the free check asks the engine to follow the file", () => {
        expect(read("../../lunora/http.ts")).toMatch(/budget: planById\("free"\)\.limits\.pagesPerCheck, locale, origin, pinned: \[\], respectRobots: true, rotation: \[\]/u);
        expect(read("../../lunora/runs.ts")).not.toContain("respectRobots");
    });
});

describe("the terms state what the code decides", () => {
    const terms = read("../../src/routes/terms.tsx");

    it("gives the days of the grace after a failed payment as the code sets them", () => {
        const grace = /export const GRACE_MS = (\d+) \* /.exec(read("../../lunora/lib/billing.ts"))?.[1];

        expect(grace).toBe("7");
        expect(terms).toContain("bis sieben Tage nach Ende der bezahlten Zeit");
    });

    it("gives the referral share and the minimum payout as the code sets them", () => {
        const referral = read("../../lunora/lib/referral.ts");
        const percent = /export const COMMISSION_PERCENT = (\d+);/.exec(referral)?.[1];
        const months = /export const COMMISSION_MONTHS = (\d+);/.exec(referral)?.[1];
        const minimum = /export const MIN_PAYOUT_MINOR = (\d+);/.exec(referral)?.[1];

        expect(terms).toContain(`${String(percent)} % des Netto-Katalogpreises`);
        expect(terms).toContain(`für ${String(months)} Monate`);
        expect(terms).toContain(`mindestens ${String(Number(minimum) / 100)} Euro`);
    });

});

describe("the version of the terms", () => {
    it("is the one the page shows and the sign-up stores", () => {
        const version = /export const TERMS_VERSION = "([^"]+)";/.exec(read("../../src/lib/terms-version.ts"))?.[1];

        expect(version).toBeDefined();
        expect(read("../../src/routes/terms.tsx")).toContain(`Version ${String(version)}`);
    });
});

describe("the liability and change clauses of the terms", () => {
    const terms = read("../../src/routes/terms.tsx");
    const liability = terms.slice(terms.indexOf('title: "§ 15 Mängel"'), terms.indexOf('title: "§ 16 Haftung"') + 'title: "§ 16 Haftung"'.length);
    const paragraphs = [...liability.matchAll(/\((\d)\) /g)].map((match) => Number(match[1]));

    it("holds no cap on the liability and no deemed consent", () => {
        expect(terms).not.toContain("zwölf monatliche Nettoentgelte");
        expect(terms).not.toContain("Vertragsjahr");
        expect(terms).not.toContain("gilt das als Zustimmung");
        expect(terms).not.toContain("Widersprichst Du nicht bis zum Wirksamwerden");
        expect(terms).toContain("Sie gelten, wenn Du ihnen im Dienst ausdrücklich zustimmst.");
    });

    it("numbers the paragraphs of § 16 one to six and refers only to those", () => {
        expect(paragraphs).toEqual([1, 2, 3, 4, 5, 6]);

        const references = [...terms.matchAll(/§ 16 Abs\. \d(?: und \d)?/g)].map((match) => match[0]);

        expect(references).toEqual(["§ 16 Abs. 4", "§ 16 Abs. 1 und 3", "§ 16 Abs. 4"]);
        expect(terms).toContain("nur § 7 und § 16 Abs. 4");
        expect(terms).toContain("nach § 16 Abs. 1 und 3; gegenüber Verbrauchern gilt § 16 Abs. 4");
        expect(terms).toContain("(3) Im Plan Free und bei der Prüfung ohne Konto gilt Absatz 2; Absatz 1 bleibt unberührt.");
        expect(terms).toContain("(4) Gegenüber Verbrauchern, die die Prüfung ohne Konto nutzen, gilt die gesetzliche Haftung; die Absätze 2 und 3 gelten für sie nicht.");
    });

    it("lets no other legal page promise a cap or a deemed consent", () => {
        for (const page of ["dpa", "privacy", "scanning-terms", "sub-processors"]) {
            const text = read(`../../src/routes/${page}.tsx`);

            expect(text, page).not.toContain("als Zustimmung");
            expect(text, page).not.toContain("monatliche Nettoentgelte");
        }

        expect(read("../../src/components/landing/faq-data.ts")).not.toContain("als Zustimmung");
    });
});

describe("the statements on data flows", () => {
    it("says that the IANA does not receive the domain, on every page that names it", () => {
        for (const page of ["privacy", "scanning-terms", "sub-processors"]) {
            const text = read(`../../src/routes/${page}.tsx`);

            expect(text, page).toContain("data.iana.org");
            expect(text, page).not.toMatch(/IANA[^.]*und das Register[^.]*erhalten/);
        }

        expect(read("../../src/routes/privacy.tsx")).toContain("die Domain erhält sie nicht");
    });

    it("dates the transfer paragraph once", () => {
        const privacy = read("../../src/routes/privacy.tsx");

        expect(privacy).toContain("Stand 22.12.2026, nach dem Verzeichnis");
        expect(privacy).not.toContain("Stand 14.12.2026");
        expect(privacy).not.toContain("Stand 18.12.2026");
    });

    it("describes the free-check counters by a keyed check value, not the address itself", () => {
        const privacy = read("../../src/routes/privacy.tsx");

        expect(privacy).toContain("mit einem geheimen Schlüssel einen Prüfwert");
        expect(privacy).not.toContain("unverändert als Schlüssel eines Zählers");
    });
});

describe("the consent banner", () => {
    it("states its own purpose instead of the library's text about personalised content", () => {
        const provider = read("../../src/providers/consent-provider.tsx");

        expect(provider).not.toContain("persönliche Inhalte");
        expect(provider).toContain("Wir möchten messen, welche Seiten aufgerufen werden");
        expect(provider).toContain("We would like to measure which pages are viewed");
        expect(provider).toContain("messages }");
    });
});

describe("the tax numbers on the legal pages", () => {
    const pages = ["accessibility", "dpa", "legal-notice", "privacy", "right-of-withdrawal", "scanning-terms", "security", "sub-processors", "terms"] as const;

    it("states the VAT ID and the economic ID in the imprint", () => {
        const imprint = read("../../src/routes/legal-notice.tsx");
        const vat = /Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG: (DE\d{9})/.exec(imprint)?.[1];

        expect(vat).toBeDefined();
        expect(imprint).toContain(`Wirtschafts-Identifikationsnummer gemäß § 139c AO: ${String(vat)}-00001`);
    });

    it("never publishes a German tax number (Steuernummer)", () => {
        for (const page of pages) {
            expect(read(`../../src/routes/${page}.tsx`), page).not.toMatch(/\b\d{2,3}\/\d{3}\/\d{4,5}\b/);
        }
    });
});

describe("the security contact", () => {
    const txt = read("../../public/.well-known/security.txt");

    it("names the operator's address of brand.ts, the policy page and an expiry within a year of the terms version", () => {
        const email = /export const OPERATOR_EMAIL = "([^"]+)";/.exec(read("../../src/brand.ts"))?.[1];
        const version = /export const TERMS_VERSION = "([^"]+)";/.exec(read("../../src/lib/terms-version.ts"))?.[1];
        const expires = /^Expires: (.+)$/m.exec(txt)?.[1];
        const days = (Date.parse(String(expires)) - Date.parse(String(version))) / 86_400_000;

        expect(txt).toContain(`Contact: mailto:${String(email)}`);
        expect(txt).toContain("Policy: https://lanthari.de/security");
        expect(days).toBeGreaterThan(0);
        expect(days).toBeLessThanOrEqual(366);
        expect(read("../../src/routes/security.tsx")).toContain('createFileRoute("/security")');
    });
});

describe("the list of exported data in section 12 of the terms", () => {
    const scope = read("../../lunora/lib/data-export-scope.ts");
    const exported = [...scope.slice(scope.indexOf("export const EXPORTED_TABLES"), scope.indexOf("export const NOT_EXPORTED_TABLES")).matchAll(/table: "(\w+)"/g)].map((match) => match[1] as string);
    const phrases: Record<string, string> = {
        alert_channels: "Benachrichtigungskanäle ohne Zugangsdaten",
        check_allowance: "Zähler der Prüfungen auf Anforderung",
        client_contacts: "Kunden und Kontakte",
        client_invites: "offene Einladungen",
        client_reports: "verschickten Monatsberichte",
        clients: "Kunden und Kontakte",
        finding_states: "Notizen und Zuweisungen zu Befunden",
        legal_texts: "gespeicherten Texte von Impressum und Datenschutzerklärung",
        manual_checks: "Ergebnisse manueller Prüfungen",
        org_settings: "Einstellungen der Organisation",
        page_changes: "erfasste Änderungen von Seiten",
        report_opt_outs: "Empfänger von Meldungen und Monatsberichten",
        saas_activity: "Aktivitätsverlauf",
        site_inventory: "Seitenlisten",
        site_links: "Seitenlisten",
        site_pages: "Seitenlisten",
        sites: "Websites mit ihren Einstellungen",
        statement_answers: "Erklärung zur Barrierefreiheit",
        terms_acceptances: "Annahme dieser Bedingungen",
        terms_answers: "Annahme dieser Bedingungen",
    };

    it("names every table the export contains, so a new table forces a decision here and in the text", () => {
        expect(Object.keys(phrases).sort()).toStrictEqual([...exported].sort());

        const terms = read("../../src/routes/terms.tsx");

        for (const [table, phrase] of Object.entries(phrases)) {
            expect(terms, table).toContain(phrase);
        }
    });

    it("states the row caps of the export as the code sets them", () => {
        const data = read("../../lunora/data-export.ts");
        const rows = /const ROW_CAP = ([\d_]+);/.exec(data)?.[1]?.replaceAll("_", "");
        const texts = /const TEXT_CAP = (\d+);/.exec(data)?.[1];

        expect(rows).toBe("10000");
        expect(texts).toBe("300");
        expect(read("../../src/routes/terms.tsx")).toContain("höchstens 10.000 Zeilen exportiert (die gespeicherten Texte höchstens 300)");
    });
});

describe("where the check container runs", () => {
    const pages = ["dpa", "privacy", "sub-processors"] as const;
    const containers = /"containers":\s*\[[\s\S]*?\n\s*\],/.exec(read("../../wrangler.jsonc"))?.[0] ?? "";
    const engineDurable = /"class_name": "EngineDurableContainer"[\s\S]*?\n\s*\}/.exec(containers)?.[0] ?? "";
    const engineLink = read("../../lunora/lib/engine-link.ts");
    const jurisdiction = read("../../lunora/lib/jurisdiction.ts");
    // A durable-object-scheduled container has no application-level constraints: placement follows the EU-pinned Durable Object namespace.
    const pinned =
        /"scheduling_policy":\s*"durable_object"/.test(engineDurable) &&
        /DO_JURISDICTION:\s*DurableObjectJurisdiction\s*=\s*"eu"/.test(jurisdiction) &&
        /getContainer\([^)]*\{\s*jurisdiction:\s*DO_JURISDICTION\s*\}/.test(engineLink);

    it("reads the engine's durable container from the configuration", () => {
        expect(engineDurable).toContain('"scheduling_policy": "durable_object"');
    });

    it.each(pages)("%s says the container is pinned to the EU exactly when the configuration pins it", (page) => {
        const text = read(`../../src/routes/${page}.tsx`);
        const says = text.includes("Der Prüf-Container ist auf die Jurisdiktion „EU“ von Cloudflare festgelegt; Container-Abbilder und Sicherungen des Containers können außerhalb der EU gespeichert sein.");
        const saysUnlimited = text.includes("Der Prüf-Container, die Warteschlangen") || text.includes("Standort dieses Containers ist nicht auf die EU beschränkt");

        expect(says, page).toBe(pinned);
        expect(saysUnlimited, page).toBe(!pinned);
    });
});

describe("the mailbox behind the support address", () => {
    it("names who receives a mail to us, so a change of the mailbox changes the text too", () => {
        const privacy = read("../../src/routes/privacy.tsx");

        expect(privacy).toContain("leitet sie an unser Postfach bei Gmail weiter");
        expect(privacy).toContain("Google Ireland Limited");
    });
});
