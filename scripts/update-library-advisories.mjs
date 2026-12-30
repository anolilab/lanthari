/**
 * Asks OSV.dev for the published vulnerabilities of the libraries in src/lib/site-check/data/page-libraries.ts and writes the compact file
 * the outdated-library rule reads: src/lib/site-check/data/library-advisories.generated.json. Only names of npm packages are sent.
 *
 * Usage: node scripts/update-library-advisories.mjs
 */
import { execFileSync } from "node:child_process";
import { stat, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const API_URL = "https://api.osv.dev/v1/query";
const OUTPUT = fileURLToPath(new URL("../src/lib/site-check/data/library-advisories.generated.json", import.meta.url));

/** The output stays under this size so the data does not weigh down the bundle. */
const MAX_BYTES = 100_000;

/** A low one is a hint too small to report. */
const SEVERITIES = new Set(["CRITICAL", "HIGH", "MODERATE"]);

/** The version ranges of one OSV range: each `introduced` opens one, the next `fixed` or `last_affected` closes it. */
const toRanges = (events) => {
    const ranges = [];

    for (const event of events) {
        if (event.introduced !== undefined) {
            ranges.push({ from: event.introduced });
        } else if (event.fixed !== undefined) {
            ranges.at(-1).before = event.fixed;
        } else if (event.last_affected !== undefined) {
            ranges.at(-1).through = event.last_affected;
        } else {
            throw new Error(`Unknown event ${JSON.stringify(event)}`);
        }
    }

    return ranges;
};

/** Turns OSV's vulnerabilities of `npm` into the compact advisories: GitHub's reviewed ones that are not withdrawn and at least moderate. */
const toAdvisories = (npm, vulnerabilities) =>
    vulnerabilities
        .filter((entry) => entry.id.startsWith("GHSA-") && entry.withdrawn === undefined && SEVERITIES.has(entry.database_specific?.severity))
        .map((entry) => {
            const affected = entry.affected.filter((item) => item.package.ecosystem === "npm" && item.package.name === npm);
            // An advisory names its versions as ranges, or one by one when there is no range.
            const ranges = affected.flatMap((item) =>
                item.ranges
                    ? item.ranges.filter((range) => range.type === "SEMVER").flatMap((range) => toRanges(range.events))
                    : (item.versions ?? []).map((version) => ({ from: version, through: version })),
            );

            if (ranges.length === 0) {
                throw new Error(`${entry.id} names no version of ${npm}`);
            }

            return {
                id: entry.aliases?.find((alias) => alias.startsWith("CVE-")) ?? entry.id,
                ranges: [...new Map(ranges.map((range) => [JSON.stringify(range), range])).values()],
            };
        })
        // CVE numbers before GitHub's own, the newest first: a finding names the first ones. Plain code-unit order, so the output does not
        // depend on the machine's locale data.
        .toSorted((a, b) => Number(b.id.startsWith("CVE-")) - Number(a.id.startsWith("CVE-")) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

const fetchVulnerabilities = async (npm) => {
    const found = [];
    let pageToken;

    do {
        // eslint-disable-next-line no-await-in-loop -- each page names the next
        const response = await fetch(API_URL, {
            body: JSON.stringify({ package: { ecosystem: "npm", name: npm }, ...(pageToken === undefined ? {} : { page_token: pageToken }) }),
            method: "POST",
        });

        if (!response.ok) {
            throw new Error(`OSV answered ${response.status} for ${npm}`);
        }

        // eslint-disable-next-line no-await-in-loop -- each page names the next
        const page = await response.json();

        found.push(...(page.vulns ?? []));
        pageToken = page.next_page_token;
    } while (pageToken !== undefined);

    return found;
};

const main = async () => {
    const { PAGE_LIBRARIES } = await import("../src/lib/site-check/data/page-libraries.ts");
    const packages = {};

    for (const npm of PAGE_LIBRARIES.map((library) => library.npm).toSorted()) {
        // eslint-disable-next-line no-await-in-loop -- one request after the other is polite to a free service
        packages[npm] = toAdvisories(npm, await fetchVulnerabilities(npm));

        if (packages[npm].length === 0) {
            throw new Error(`No advisory for ${npm}: take it out of page-libraries.ts`);
        }
    }

    await writeFile(OUTPUT, JSON.stringify({ source: "https://osv.dev", licence: "CC-BY-4.0", retrievedOn: new Date().toISOString().slice(0, 10), packages }));
    // The repository formats JSON with prettier; doing it here keeps the committed file stable under `lint:prettier`.
    execFileSync("pnpm", ["exec", "prettier", "--write", OUTPUT], { stdio: "inherit" });

    const { size: bytes } = await stat(OUTPUT);

    if (bytes > MAX_BYTES) {
        throw new Error(`The output is ${bytes} bytes, over the limit of ${MAX_BYTES}`);
    }

    console.log(`Wrote ${Object.values(packages).flat().length} advisories (${bytes} bytes) to ${OUTPUT}`);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await main();
}

export { toAdvisories };
