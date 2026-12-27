import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { checkUrl, withScheme } from "@/lib/public-url/url";
import { exportText } from "@/lib/site-check/report/export-file";
import { buildReport } from "@/lib/site-check/report/model";
import httpRules from "@/lib/site-check/rules/registry";
import { runSearchAndTechnicalChecks } from "@/lib/site-check/summary.server";
import type { Locale } from "@/lib/site-check/types";

/**
 * The search and technical checks from the command line, for a CI job: `pnpm -s site-check https://example.com`. The
 * `-s` keeps pnpm's own banner out of the JSON on standard output.
 * The report goes to standard output as JSON, a one-line summary to standard error. The loader is the one the page
 * uses, so it refuses addresses that are not public.
 *
 * Exit code 0: the check ran and nothing reached the threshold. 1: it ran and a finding reached the threshold.
 * 2: it did not run (a wrong argument, an address that may not be checked, or a start page that did not answer).
 */

type FailLevel = "high" | "low" | "medium" | "none";
const FAIL_LEVELS: ReadonlySet<string> = new Set<FailLevel>(["high", "low", "medium", "none"]);

const USAGE = `Usage: pnpm -s site-check <address> [--locale de|en] [--fail-on high|medium|low|none]

  --locale   language of the texts in the report (default: en)
  --fail-on  lowest severity that makes the exit code 1 (default: high)`;

interface Options {
    failOn: FailLevel;
    locale: Locale;
    url: string;
}

const isFailLevel = (value: string): value is FailLevel => FAIL_LEVELS.has(value);

const parseOptions = (argv: string[]): Options | { error: string } => {
    let parsed;

    try {
        parsed = parseArgs({
            allowPositionals: true,
            args: argv,
            options: { "fail-on": { default: "high", type: "string" }, locale: { default: "en", type: "string" } },
        });
    } catch (error) {
        return { error: error instanceof Error ? error.message : "The arguments could not be read." };
    }

    const [url, ...extra] = parsed.positionals;
    const { "fail-on": failOn, locale } = parsed.values;

    if (url === undefined || extra.length > 0) {
        return { error: "Give exactly one address." };
    }

    if (locale !== "de" && locale !== "en") {
        return { error: "The locale must be de or en." };
    }

    if (!isFailLevel(failOn)) {
        return { error: "The threshold must be high, medium, low or none." };
    }

    return { failOn, locale, url };
};

/** True when the report has a finding at the threshold or above. */
const isThresholdReached = (counts: { high: number; low: number; medium: number }, failOn: FailLevel): boolean => {
    switch (failOn) {
        case "high": {
            return counts.high > 0;
        }
        case "low": {
            return counts.high + counts.medium + counts.low > 0;
        }
        case "medium": {
            return counts.high + counts.medium > 0;
        }
        default: {
            return false;
        }
    }
};

interface Io {
    err: (text: string) => void;
    out: (text: string) => void;
    /** Replaced in tests, so no test touches the network. */
    scan?: typeof runSearchAndTechnicalChecks;
}

const runCli = async (argv: string[], { err, out, scan = runSearchAndTechnicalChecks }: Io): Promise<number> => {
    const options = parseOptions(argv);

    if ("error" in options) {
        err(`${options.error}\n\n${USAGE}\n`);

        return 2;
    }

    const checked = checkUrl(withScheme(options.url));

    if ("error" in checked) {
        err(`This address cannot be checked (${checked.error}). Only public web addresses without a port can be checked.\n`);

        return 2;
    }

    const result = await scan(checked.url.origin);

    if (!result.startLoaded && result.elsewhere === undefined) {
        err("The start page could not be loaded, so nothing could be checked.\n");

        return 2;
    }

    const model = buildReport([...result.findings, ...result.notTested], {
        locale: options.locale,
        pagesChecked: result.pagesChecked,
        rules: httpRules,
        scannedOn: new Date().toISOString().slice(0, 10),
        site: result.site,
    });
    const { counts } = model;

    out(exportText(model));
    err(
        `${model.site}: ${String(counts.total)} findings (${String(counts.high)} high, ${String(counts.medium)} medium, ${String(counts.low)} low), ${String(model.notTested.length)} not tested, ${String(model.pagesChecked ?? 0)} pages, rules version ${String(model.rulesVersion)}\n`,
    );

    return isThresholdReached(counts, options.failOn) ? 1 : 0;
};

const isEntryPoint = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
    process.exitCode = await runCli(process.argv.slice(2), {
        err: (text) => process.stderr.write(text),
        out: (text) => process.stdout.write(text),
    });
}

export type { Io };
export { isThresholdReached, parseOptions, runCli };
