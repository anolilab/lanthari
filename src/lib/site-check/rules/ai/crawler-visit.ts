import type { CrawlerVisit, CrawlerVisitOutcome, HttpScan } from "@/lib/site-check/http-types";
import { OPENAI_BOTS, PERPLEXITY_BOTS } from "@/lib/site-check/rules/ai/sources";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * Information only, never a finding: how the start page answered when the check asked for it under the name of AI crawlers (OAI-SearchBot and PerplexityBot), from its own address. The operators tell
 * site owners to let their crawler in by name and by address, so a site that is protected well turns this visit away, and a site that lets it in says nothing about the real crawler either. The
 * row always has the severity ok, is one row, and is never "not tested": a visit that could not be judged is a sentence in it, so it never makes a check partial.
 *
 * The visit is made by the check of a verified site when the service says it is due, at most once in 30 days; in between the row shows the last visit with its date (`probe/ai-crawler-visit.server.ts`).
 */

const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

const namesOf = (visit: CrawlerVisit, outcome: CrawlerVisitOutcome): string =>
    visit.outcomes
        .filter((entry) => entry.outcome === outcome)
        .map((entry) => entry.crawler)
        .join(", ");

const crawlerVisit: RuleDefinition<HttpScan> = {
    basis: [OPENAI_BOTS, PERPLEXITY_BOTS],
    evaluate: ({ crawlerVisit: visit }): RuleResult[] => {
        if (visit === undefined || visit.outcomes.every((entry) => entry.outcome === "not-asked")) {
            return [];
        }

        const letIn = namesOf(visit, "let-in");
        const turnedAway = namesOf(visit, "turned-away");
        const unjudged = namesOf(visit, "unjudged");
        const notAsked = namesOf(visit, "not-asked");
        const day = new Date(visit.at);
        const [year, month, date] = day.toISOString().slice(0, 10).split("-");
        const hasTurned = turnedAway !== "";

        return [
            {
                severity: "ok",
                state: "ok",
                values: {
                    allIn: !hasTurned && unjudged === "" ? 1 : 0,
                    dateDe: `${date ?? ""}.${month ?? ""}.${year ?? ""}`,
                    dateEn: `${String(Number(date))} ${MONTHS_EN[Number(month) - 1] ?? ""} ${year ?? ""}`,
                    hasLetIn: letIn === "" ? 0 : 1,
                    hasNotAsked: notAsked === "" ? 0 : 1,
                    hasTurned: hasTurned ? 1 : 0,
                    hasUnjudged: unjudged === "" ? 0 : 1,
                    letIn,
                    notAsked,
                    turned: hasTurned ? 1 : 0,
                    turnedAway,
                    undecided: !hasTurned && letIn === "" && unjudged !== "" ? 1 : 0,
                    unjudged,
                },
            },
        ];
    },
    group: "ai",
    id: "ai-crawler-visit",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Am {dateDe} hat die Prüfung die Startseite zusätzlich unter dem Namen von KI-Crawlern abgerufen, von der eigenen Adresse der Prüfung aus. {allIn:Alle abgerufenen Namen wurden eingelassen.|}{turned:Mindestens ein Name wurde abgewiesen, während die Prüfung unter ihrem eigenen Namen durchkam.|}{undecided:Das Ergebnis ließ sich nicht beurteilen.|} {hasLetIn:Eingelassen: |}{letIn}{hasLetIn:. |}{hasTurned:Abgewiesen: |}{turnedAway}{hasTurned:. |}{hasUnjudged:Nicht beurteilbar: |}{unjudged}{hasUnjudged:. |}{hasNotAsked:Nicht abgerufen, weil die robots.txt der Website diesen Namen sperrt: |}{notAsked}{hasNotAsked:. |}Das ist eine Information und kein Mangel. Die Betreiber raten, ihren Crawler nach Namen und nach veröffentlichten Adressen zuzulassen, und ein Schutzdienst kann beides zusammen prüfen. Die Prüfung kommt von einer anderen Adresse. Dass eine gut geschützte Website sie abweist, ist deshalb normal und kein Beweis, dass der echte Crawler ausgesperrt ist. Ein Einlass ist ebenso kein Beweis, dass er durchkommt. Die Prüfung ruft die Seite höchstens einmal in 30 Tagen so ab und zeigt dazwischen das letzte Ergebnis mit seinem Datum.",
            recommendation:
                "Nichts zu tun, wenn die Website für KI-Suchen erreichbar sein soll und die Crawler durchkommen. So lässt sich das herausfinden: 1. Im Protokoll der Firewall oder des CDN nach den Namen OAI-SearchBot und PerplexityBot suchen, zusammen mit den Adressen, die die Betreiber veröffentlichen. 2. Stehen dort Abweisungen oder Prüfseiten, den Crawler nach Namen und nach Adresse zulassen. Die Adresslisten der Betreiber: `https://openai.com/searchbot.json` und `https://www.perplexity.ai/perplexitybot.json`. 3. In der robots.txt darf der Crawler nicht gesperrt sein. Soll die Website nicht in KI-Suchen erscheinen, bleibt alles, wie es ist.",
            title: "Abruf unter dem Namen von KI-Crawlern",
        },
        en: {
            observation:
                "On {dateEn} the check also requested the start page under the name of AI crawlers, from the check's own address. {allIn:Every name that was requested was let in.|}{turned:At least one name was turned away while the check got through under its own name.|}{undecided:The result could not be judged.|} {hasLetIn:Let in: |}{letIn}{hasLetIn:. |}{hasTurned:Turned away: |}{turnedAway}{hasTurned:. |}{hasUnjudged:Could not be judged: |}{unjudged}{hasUnjudged:. |}{hasNotAsked:Not requested because the site's robots.txt blocks that name: |}{notAsked}{hasNotAsked:. |}This is information and no defect. The operators advise to allow their crawler by name and by published addresses, and a protection service can check both together. The check comes from another address. So it is normal for a well protected site to turn it away, and no proof that the real crawler is locked out. Being let in is no proof either that it gets through. The check requests the page like this at most once in 30 days and shows the last result with its date in between.",
            recommendation:
                "Nothing to do if the site should be reachable for AI searches and the crawlers get through. To find out: 1. Search the log of the firewall or the CDN for the names OAI-SearchBot and PerplexityBot, together with the addresses the operators publish. 2. If it shows refusals or challenge pages, allow the crawler by name and by address. The operators' address lists: `https://openai.com/searchbot.json` and `https://www.perplexity.ai/perplexitybot.json`. 3. The crawler must not be blocked in robots.txt. If the site should not appear in AI searches, leave everything as it is.",
            title: "Visit under the names of AI crawlers",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "ai-readable",
};

export default crawlerVisit;
