/**
 * Downloads the Open Cookie Database CSV (Apache-2.0) and writes the compact file the cookie classifier reads:
 * src/lib/site-check/data/cookies.generated.json. Only the fields the classifier uses are kept.
 *
 * Usage: node scripts/update-cookie-db.mjs [path-to-a-local-csv]
 */
import { execFileSync } from "node:child_process";
import { readFile, stat, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const SOURCE_URL = "https://raw.githubusercontent.com/jkwakman/Open-Cookie-Database/master/open-cookie-database.csv";
const REPOSITORY_URL = "https://github.com/jkwakman/Open-Cookie-Database";
const LICENCE_URL = "https://github.com/jkwakman/Open-Cookie-Database/blob/master/LICENSE";
const OUTPUT = fileURLToPath(new URL("../src/lib/site-check/data/cookies.generated.json", import.meta.url));

/** The output stays under this size so the data does not weigh down the bundle. */
const MAX_BYTES = 400_000;

const CATEGORIES = new Set(["Analytics", "Functional", "Marketing", "Necessary", "Personalization", "Security"]);

const EXPECTED_HEADER = [
    "ID",
    "Platform",
    "Category",
    "Cookie / Data Key name",
    "Domain",
    "Description",
    "Retention period",
    "Data Controller",
    "User Privacy & GDPR Rights Portals",
    "Wildcard match",
];

/** A small CSV reader: quoted fields, doubled quotes, commas and line breaks inside quotes, CRLF and a leading BOM. */
const parseCsv = (input) => {
    const text = input.startsWith("﻿") ? input.slice(1) : input;
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let index = 0; index < text.length; index += 1) {
        const char = text[index];

        if (inQuotes) {
            if (char === '"' && text[index + 1] === '"') {
                field += '"';
                index += 1;
            } else if (char === '"') {
                inQuotes = false;
            } else {
                field += char;
            }
        } else if (char === '"') {
            inQuotes = true;
        } else if (char === ",") {
            row.push(field);
            field = "";
        } else if (char === "\n" || char === "\r") {
            if (char === "\r" && text[index + 1] === "\n") {
                index += 1;
            }

            row.push(field);
            rows.push(row);
            row = [];
            field = "";
        } else {
            field += char;
        }
    }

    if (inQuotes) {
        throw new Error("The CSV ends inside a quoted field");
    }

    if (field !== "" || row.length > 0) {
        row.push(field);
        rows.push(row);
    }

    return rows;
};

/** Turns CSV text into the compact entries. Throws when the columns or categories are not the ones this script knows. */
const toEntries = (csvText) => {
    const [header, ...records] = parseCsv(csvText);

    if (JSON.stringify(header) !== JSON.stringify(EXPECTED_HEADER)) {
        throw new Error(`The CSV header changed: ${JSON.stringify(header)}`);
    }

    const seen = new Set();
    const entries = [];

    for (const record of records) {
        if (record.length === 1 && record[0] === "") {
            continue;
        }

        if (record.length !== EXPECTED_HEADER.length) {
            throw new Error(`A row has ${record.length} columns instead of ${EXPECTED_HEADER.length}: ${record[0]}`);
        }

        const [, platform, category, name, , , retention, controller, , wildcard] = record;

        if (!CATEGORIES.has(category)) {
            throw new Error(`Unknown category "${category}" for ${name}`);
        }

        if (wildcard !== "0" && wildcard !== "1") {
            throw new Error(`Unknown wildcard flag "${wildcard}" for ${name}`);
        }

        const entry = {
            category,
            name: name.trim(),
            retention: retention.trim(),
            vendor: controller.trim() || platform.trim(),
            ...(wildcard === "1" ? { wildcard: true } : {}),
        };
        const key = JSON.stringify(entry);

        if (entry.name !== "" && !seen.has(key)) {
            seen.add(key);
            entries.push(entry);
        }
    }

    // Plain code-unit order, so the output does not depend on the machine's locale data.
    const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

    return entries.toSorted(
        (a, b) => compare(a.name, b.name) || compare(a.vendor, b.vendor) || compare(a.category, b.category) || compare(a.retention, b.retention),
    );
};

const render = (entries, retrievedOn) =>
    `${[
        "{",
        `"source": ${JSON.stringify(REPOSITORY_URL)},`,
        `"licence": ${JSON.stringify(LICENCE_URL)},`,
        `"retrievedOn": ${JSON.stringify(retrievedOn)},`,
        '"entries": [',
        entries.map((entry) => JSON.stringify(entry)).join(",\n"),
        "]",
        "}",
    ].join("\n")}\n`;

const main = async () => {
    const [localCsv] = process.argv.slice(2);
    let csvText;

    if (localCsv) {
        csvText = await readFile(localCsv, "utf8");
    } else {
        const response = await fetch(SOURCE_URL);

        if (!response.ok) {
            throw new Error(`Download failed: ${response.status}`);
        }

        csvText = await response.text();
    }

    const entries = toEntries(csvText);

    await writeFile(OUTPUT, render(entries, new Date().toISOString().slice(0, 10)));
    // The repository formats JSON with prettier; doing it here keeps the committed file stable under `lint:prettier`.
    execFileSync("pnpm", ["exec", "prettier", "--write", OUTPUT], { stdio: "inherit" });

    const { size: bytes } = await stat(OUTPUT);

    if (bytes > MAX_BYTES) {
        throw new Error(`The output is ${bytes} bytes, over the limit of ${MAX_BYTES}`);
    }

    console.log(`Wrote ${entries.length} entries (${bytes} bytes) to ${OUTPUT}`);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await main();
}

export { parseCsv, toEntries };
