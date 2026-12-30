/**
 * A pasted list or a CSV file of websites as rows: the address, and optionally a name and a client. Pure, so the page shows with the same
 * rules what the tests check. The server does not trust any of it: `sites.createMany` checks every address, name and client again.
 */
import { clientDisplayName, MAX_CLIENT_NAME } from "./client-name.js";
import type { AddressProblem } from "./site-address.js";
import { normalizeSiteAddress } from "./site-address.js";

/** The longest name a website has (`sites.create`). */
export const MAX_SITE_NAME = 120;

/** What is wrong with a row: its address, or that it does not fit the list. */
export type RowProblem = AddressProblem | "client-long" | "columns" | "name-long" | "twice";

export interface SiteListRow {
    /** The address as it was written. */
    address: string;
    /** The client's name, tidied; empty for none. */
    client: string;
    /** The host the address stands for; missing when the address is wrong. */
    host?: string;
    /** The line of the text the row starts on, from 1. */
    line: number;
    name: string;
    problem?: RowProblem;
}

type Column = "address" | "client" | "name";

/** The words of a header line, in German and English, lower case. */
const HEADER: Readonly<Record<string, Column>> = {
    address: "address",
    adresse: "address",
    client: "client",
    customer: "client",
    domain: "address",
    kunde: "client",
    name: "name",
    site: "address",
    url: "address",
    website: "address",
};

const POSITIONS: readonly Column[] = ["address", "name", "client"];

interface Line {
    cells: string[];
    line: number;
}

/** The separator of the whole text: a tab (cells copied from a spreadsheet), else `;` (a German CSV), else `,`. */
const separatorOf = (text: string): string => ["\t", ";"].find((candidate) => text.includes(candidate)) ?? ",";

/** The lines as cells, read as RFC 4180 does: a quoted cell may hold the separator, a doubled quote and a line break. Empty lines are left out. */
const linesOf = (text: string): Line[] => {
    const separator = separatorOf(text);
    const lines: Line[] = [];
    let cells: string[] = [];
    let cell = "";
    let quoted = false;
    let line = 1;
    let startedOn = 1;

    const endCell = (): void => {
        cells.push(cell.trim());
        cell = "";
    };
    const endLine = (): void => {
        endCell();

        if (cells.some((entry) => entry !== "")) {
            lines.push({ cells, line: startedOn });
        }

        cells = [];
    };

    for (let index = 0; index < text.length; index += 1) {
        const character = text[index] as string;

        if (quoted) {
            if (character === '"' && text[index + 1] === '"') {
                cell += '"';
                index += 1;
            } else if (character === '"') {
                quoted = false;
            } else {
                cell += character;
            }
        } else if (character === '"' && cell.trim() === "") {
            cell = "";
            quoted = true;
        } else if (character === separator) {
            endCell();
        } else if (character === "\n") {
            endLine();
        } else {
            cell += character;
        }

        if (character === "\n") {
            line += 1;

            if (!quoted) {
                startedOn = line;
            }
        }
    }

    endLine();

    return lines;
};

/** The columns a header line names, or `undefined` when the line is no header: every cell must be a known word, and one of them the address. */
const headerOf = (cells: readonly string[]): (Column | undefined)[] | undefined => {
    const columns = cells.map((entry) => HEADER[entry.toLowerCase()]);

    return columns.includes("address") && cells.every((entry, index) => entry === "" || columns[index] !== undefined) ? columns : undefined;
};

const problemOf = (row: { client: string; extra: boolean; name: string }): RowProblem | undefined => {
    if (row.extra) {
        return "columns";
    }

    if (row.name.length > MAX_SITE_NAME) {
        return "name-long";
    }

    return row.client.length > MAX_CLIENT_NAME ? "client-long" : undefined;
};

export const parseSiteList = (input: string): SiteListRow[] => {
    const lines = linesOf(input.replace(/^\uFEFF/u, "").replaceAll(/\r\n?/gu, "\n"));
    const header = lines[0] === undefined ? undefined : headerOf(lines[0].cells);
    const columns = header ?? POSITIONS;
    const seen = new Set<string>();

    return (header === undefined ? lines : lines.slice(1)).map(({ cells, line }) => {
        const at = (column: Column): string => cells[columns.indexOf(column)] ?? "";
        const row = { address: at("address"), client: clientDisplayName(at("client")), line, name: clientDisplayName(at("name")) };
        const extra = cells.some((entry, index) => entry !== "" && columns[index] === undefined);
        const address = normalizeSiteAddress(row.address);

        if (!address.ok) {
            return { ...row, problem: address.problem };
        }

        const { host } = address;
        const problem = seen.has(host) ? "twice" : problemOf({ ...row, extra });

        seen.add(host);

        return { ...row, host, ...(problem === undefined ? {} : { problem }) };
    });
};

/** The text of a file: UTF-8, or Windows-1252 when it is none, which is what a German Excel writes as "CSV". */
export const decodeList = (bytes: ArrayBuffer): string => {
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder("windows-1252").decode(bytes);
    }
};
