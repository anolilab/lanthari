import { AI_CRAWLER_PURPOSES, AI_CRAWLERS } from "@/lib/site-check/data/ai-crawlers";
import { robotsAllows } from "@/lib/site-check/discover/robots";
import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import { incompleteFor, notTestedResult, pagesWithRole, startPage } from "@/lib/site-check/scan/scan";
import { isRobotsTxt } from "@/lib/site-check/scan/sitemap";
import type { Basis, MessageValues, RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * Information only: which AI crawlers the robots.txt of the site allows and which it blocks, for the crawlers whose operators
 * name a user-agent token in their own documentation (`data/ai-crawlers.ts`). Each token is tested against `/` with the same
 * robots.txt reader the check uses for itself. Blocking is a business decision, so the result has no severity and is listed with
 * the observations that need nothing.
 *
 * A server error, no answer, or a cut file means the rules are not known: the result says "not tested". Any other answer without
 * rules, a missing file included, allows everyone (RFC 9309, 2.3.1.3).
 */

const NONE = "–";

/** One basis for each operator page a token was read from, with the day it was read. */
// eslint-disable-next-line unicorn/prefer-iterator-to-array -- the lib target has no Iterator helpers
const SOURCES: Basis[] = [...new Map(AI_CRAWLERS.map((crawler) => [crawler.source, crawler])).values()].map((crawler) => {
    return {
        kind: "guidance",
        readOn: crawler.readOn,
        reference: `Crawler documentation of ${crawler.operator}`,
        referenceDe: `Crawler-Dokumentation von ${crawler.operator}`,
        url: crawler.source,
    };
});

/** The robots.txt of the site the start page landed on: the one requested from that origin. */
const robotsOf = (scan: HttpScan): PageResponse | undefined => {
    const start = startPage(scan);
    const origin = start !== undefined && URL.canParse(start.finalUrl) ? new URL(start.finalUrl).origin : undefined;
    const robots = pagesWithRole(scan, "robots");

    const isOn = (url: string): boolean => URL.canParse(url) && new URL(url).origin === origin;

    return origin === undefined ? robots[0] : robots.find((page) => isOn(page.finalUrl) || isOn(page.url));
};

const listOf = (tokens: string[]): string => (tokens.length === 0 ? NONE : tokens.join(", "));

const valuesOf = (robots: PageResponse): MessageValues => {
    // A file that is not a robots.txt (an HTML page answered with 200) or is missing has no rules and allows everyone.
    const hasRules = robots.status === 200 && isRobotsTxt(robots);
    const values: MessageValues = {};

    for (const purpose of AI_CRAWLER_PURPOSES) {
        const tokens = AI_CRAWLERS.filter((crawler) => crawler.purpose === purpose).map((crawler) => crawler.token);
        const isAllowed = (token: string): boolean => !hasRules || robotsAllows(robots.body, token)("/");

        values[`${purpose}Blocked`] = listOf(tokens.filter((token) => !isAllowed(token)));
        values[`${purpose}Allowed`] = listOf(tokens.filter((token) => isAllowed(token)));
    }

    return values;
};

const aiCrawlers: RuleDefinition<HttpScan> = {
    basis: SOURCES,
    evaluate: (scan): RuleResult[] => {
        const robots = robotsOf(scan);
        const missed = incompleteFor(scan, ["robots"])[0];

        if (robots === undefined) {
            return [notTestedResult([missed?.url ?? `${scan.origin}/robots.txt`], missed?.reason ?? "unknown")];
        }

        if (robots.status >= 500 || robots.truncated === true) {
            return [notTestedResult([robots.finalUrl], robots.truncated === true ? "truncated" : "error")];
        }

        return [{ severity: "ok", state: "ok", values: valuesOf(robots) }];
    },
    group: "seo",
    id: "seo-ai-crawlers",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Nach der robots.txt der Website sind für das Training von KI-Modellen gesperrt: {trainingBlocked}, erlaubt: {trainingAllowed}. Für die Suche von KI-Assistenten gesperrt: {searchBlocked}, erlaubt: {searchAllowed}. Für Abrufe im Auftrag eines Nutzers gesperrt: {userBlocked}, erlaubt: {userAllowed}. Für ein offenes Webarchiv gesperrt: {archiveBlocked}, erlaubt: {archiveAllowed}. Ein Strich bedeutet, dass keiner dieser Crawler in der Gruppe steht.",
            recommendation:
                "Nichts zu tun. Das ist eine Information, kein Fehler. Wer den Crawlern des Trainings den Zugriff sperrt, bleibt in der Suche von KI-Assistenten sichtbar, solange deren Such-Crawler erlaubt sind. Wer auch diese sperrt, wird dort nicht zitiert. Abrufe im Auftrag eines Nutzers können robots.txt umgehen, weil eine Person sie ausgelöst hat, und eine Sperre ist dort nur eine Bitte.",
            title: "Zugriff von KI-Crawlern laut robots.txt",
        },
        en: {
            observation:
                "By the site's robots.txt, these are blocked for training AI models: {trainingBlocked}, allowed: {trainingAllowed}. For the search of AI assistants, blocked: {searchBlocked}, allowed: {searchAllowed}. For fetches on behalf of a user, blocked: {userBlocked}, allowed: {userAllowed}. For an open web archive, blocked: {archiveBlocked}, allowed: {archiveAllowed}. A dash means none of these crawlers is in the group.",
            recommendation:
                "Nothing to do. This is information, not a defect. Blocking the training crawlers keeps the site visible in the search of AI assistants as long as their search crawlers are allowed. Blocking those too means the site is not cited there. Fetches on behalf of a user may bypass robots.txt because a person triggered them, so a block there is only a request.",
            title: "AI crawler access by robots.txt",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "seo-metadata",
};

export { robotsOf };
export default aiCrawlers;
