import { AI_CRAWLERS } from "@/lib/site-check/data/ai-crawlers";
import { robotsAllows, robotsNamesAgent, robotsUsageLines } from "@/lib/site-check/discover/robots";
import type { HttpScan, NotRunReason, PageResponse } from "@/lib/site-check/http-types";
import { robotsOf } from "@/lib/site-check/rules/seo/ai-crawlers";
import { isHtml, metaContent, parsedBody } from "@/lib/site-check/scan/html";
import { incompleteFor, startPage } from "@/lib/site-check/scan/scan";
import { isRobotsTxt } from "@/lib/site-check/scan/sitemap";

/**
 * What a site states, explicitly, about the use of its content for training AI models: the statements the two rights rules read. Only an explicit statement counts. A missing signal is no
 * statement, and neither is what a robots.txt allows by default, nor the group for every crawler (`*`) as a block of one named training crawler.
 *
 * The mechanisms and where each was read at its source on 2026-12-23:
 * - `Content-Signal` in the robots.txt, with `ai-train=yes` or `no` (contentsignals.org);
 * - `Content-Usage` in the robots.txt and as a response header, with `train-ai=y` or `n` (IETF drafts draft-ietf-aipref-attach-05 and draft-ietf-aipref-vocab-09, work in progress);
 * - the TDM Reservation Protocol (W3C community group report, 10 May 2024): `tdm-reservation` 1 reserves, 0 does not, in the file /.well-known/tdmrep.json, in a response header and in a meta tag of a page.
 *   Where several are present, the header overrides the file and the meta tag overrides both (6.7, processing priority), so only the one that wins is a statement.
 * - the block of a named training crawler in the robots.txt (`data/ai-crawlers.ts`).
 * The response header `Content-Signal` is not read: it was not found at its source.
 */

type Mechanism = "content-signal" | "content-usage-header" | "content-usage-robots" | "robots-block" | "tdmrep";

interface Statement {
    /** The label a finding names: stable, the same in both languages. */
    label: string;
    mechanism: Mechanism;
    stance: "allow" | "deny";
}

interface Signals {
    /** The mechanisms found on the site, as named in the report: also those that say nothing about training. */
    found: string[];
    /** The named training crawlers the robots.txt closes. */
    blocked: string[];
    statements: Statement[];
}

/** Everything a rule can know of the rights signals, or the reason it cannot know: the robots.txt could not be read. */
type SignalsRead = { page: string; reason: NotRunReason; state: "unreadable" } | { signals: Signals; state: "read" };

const MAX_PAIRS = 5;

/** The pairs of `key=value` of a dictionary written as the drafts and the Content-Signal line write it: `ai-train=yes, search=no`. Parameters after `;` are ignored. */
const pairsOf = (value: string): Map<string, string> =>
    new Map(
        value
            .split(",")
            .map((part) => (part.split(";", 1)[0] ?? "").trim())
            .flatMap((part): [string, string][] => {
                const at = part.indexOf("=");

                return at > 0
                    ? [
                          [
                              part.slice(0, at).trim().toLowerCase(),
                              part
                                  .slice(at + 1)
                                  .trim()
                                  .toLowerCase(),
                          ],
                      ]
                    : [];
            }),
    );

/** The usage preference of a `Content-Usage` value: without a path or with the path `/`, which covers the whole site. A value for another path says nothing about the whole. */
const wholeSiteValue = (value: string): string | undefined => {
    if (!value.startsWith("/")) {
        return value;
    }

    const [path = "", ...rest] = value.split(/[ \t]+/);

    return path === "/" ? rest.join(" ") : undefined;
};

const fromRobots = (body: string): { found: string[]; statements: Statement[] } => {
    const found: string[] = [];
    const statements: Statement[] = [];

    for (const line of robotsUsageLines(body)) {
        if (line.name === "content-signal") {
            const train = pairsOf(line.value).get("ai-train");

            found.push("Content-Signal (robots.txt)");

            if (train === "yes" || train === "no") {
                statements.push({
                    label: `Content-Signal (robots.txt): ai-train=${train}`,
                    mechanism: "content-signal",
                    stance: train === "yes" ? "allow" : "deny",
                });
            }

            continue;
        }

        const value = wholeSiteValue(line.value);
        const train = value === undefined ? undefined : pairsOf(value).get("train-ai");

        found.push("Content-Usage (robots.txt)");

        if (train === "y" || train === "n") {
            statements.push({
                label: `Content-Usage (robots.txt): train-ai=${train}`,
                mechanism: "content-usage-robots",
                stance: train === "y" ? "allow" : "deny",
            });
        }
    }

    return { found, statements };
};

/** The training crawlers a group of the robots.txt names and closes the whole site to. */
const blockedTrainingCrawlers = (body: string): string[] =>
    AI_CRAWLERS.filter((crawler) => crawler.purpose === "training" && robotsNamesAgent(body, crawler.token) && !robotsAllows(body, crawler.token)("/")).map(
        (crawler) => crawler.token,
    );

const reservationOf = (value: string | undefined): 0 | 1 | undefined => (value?.trim() === "1" ? 1 : value?.trim() === "0" ? 0 : undefined);

const fromStartPage = (page: PageResponse | undefined): { found: string[]; header: 0 | 1 | undefined; meta: 0 | 1 | undefined; statements: Statement[] } => {
    const found: string[] = [];
    const statements: Statement[] = [];

    if (page === undefined || page.status !== 200) {
        return { found, header: undefined, meta: undefined, statements };
    }

    const usage = page.headers["content-usage"];

    if (usage !== undefined) {
        const train = pairsOf(usage).get("train-ai");

        found.push("Content-Usage (Header)");

        if (train === "y" || train === "n") {
            statements.push({
                label: `Content-Usage (Header): train-ai=${train}`,
                mechanism: "content-usage-header",
                stance: train === "y" ? "allow" : "deny",
            });
        }
    }

    const header = reservationOf(page.headers["tdm-reservation"]);
    const meta = isHtml(page) ? reservationOf(metaContent(parsedBody(page), "tdm-reservation")) : undefined;

    if (header !== undefined) {
        found.push("tdm-reservation (Header)");
    }

    if (meta !== undefined) {
        found.push("tdm-reservation (Meta)");
    }

    return { found, header, meta, statements };
};

/** The statements and mechanisms of a scan. The caller has settled that the probe ran and judged the reservation file. */
const signalsOf = (scan: HttpScan): SignalsRead => {
    const robots = robotsOf(scan);
    const robotsBody = robots?.status === 200 && isRobotsTxt(robots) ? robots.body : undefined;

    if (robots === undefined || robots.status >= 500 || robots.truncated === true) {
        const missed = robots === undefined ? incompleteFor(scan, ["robots"])[0] : undefined;

        return {
            page: robots?.finalUrl ?? missed?.url ?? `${scan.origin}/robots.txt`,
            reason: robots === undefined ? (missed?.reason ?? "unknown") : robots.truncated === true ? "truncated" : "error",
            state: "unreadable",
        };
    }

    const fromFile = robotsBody === undefined ? { found: [], statements: [] } : fromRobots(robotsBody);
    const blocked = robotsBody === undefined ? [] : blockedTrainingCrawlers(robotsBody);
    const start = fromStartPage(startPage(scan));
    const tdm =
        scan.aiFiles !== undefined && "entries" in scan.aiFiles
            ? scan.aiFiles.entries.find((entry) => entry.kind === "tdmrep" && entry.outcome === "found")
            : undefined;
    const fromTdmFile = tdm?.facts?.reservation;
    // The header overrides the file, and the meta tag overrides both: the statement is the one that wins.
    const reservation = start.meta ?? start.header ?? fromTdmFile;
    const statements = [
        ...fromFile.statements,
        ...start.statements,
        ...blocked.map((token): Statement => {
            return { label: `${token}: Disallow /`, mechanism: "robots-block", stance: "deny" };
        }),
        ...(reservation === undefined
            ? []
            : [
                  {
                      label: `tdm-reservation: ${String(reservation)}`,
                      mechanism: "tdmrep" as const,
                      stance: reservation === 1 ? ("deny" as const) : ("allow" as const),
                  },
              ]),
    ];

    return {
        signals: {
            blocked,
            found: [...fromFile.found, ...start.found, ...(tdm === undefined ? [] : ["tdmrep.json"])],
            statements,
        },
        state: "read",
    };
};

/**
 * Pairs of statements that point in opposite directions, from different mechanisms. At most `MAX_PAIRS`. The block of a named crawler is not paired: a signal for every crawler that allows training and a
 * block of one named crawler are a coherent policy for different audiences, so the blocks are listed by `ai-rights-signals` and are no half of a contradiction.
 */
const oppositePairs = (statements: Statement[]): { allow: Statement; deny: Statement }[] => {
    // Each label once, before any pairing: the file decides how many lines there are, the labels are a handful, and the key of a finding is made of them.
    const distinct = [...new Map(statements.map((statement) => [statement.label, statement])).values()];
    const denies = distinct.filter((statement) => statement.stance === "deny" && statement.mechanism !== "robots-block");

    return distinct
        .filter((statement) => statement.stance === "allow")
        .flatMap((allow) => denies.filter((deny) => deny.mechanism !== allow.mechanism).map((deny) => ({ allow, deny })))
        .slice(0, MAX_PAIRS);
};

export type { Signals, SignalsRead, Statement };
export { oppositePairs, signalsOf };
