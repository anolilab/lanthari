/**
 * CSV for spreadsheets: RFC 4180 quoting, `;` as the delimiter and a UTF-8 byte order mark, which is what German Excel opens
 * correctly. Pure, so the server that builds the file and the tests read the same rules.
 */

export const DELIMITER = ";";
export const BOM = "﻿";

/** A cell that starts with one of these (after any leading spaces) is read as a formula by a spreadsheet. */
const FORMULA_START = /^[ ]*[=+\-@\t\r]/;

/** The same characters inside a cell, right after a `,`, `;` or line break (and spaces): where a reader that splits there starts a new part. */
const INNER_FORMULA_START = /(?<=[,;\r\n][ ]*)[=+\-@\t\r]/g;

/**
 * One cell as text. A value a spreadsheet would run as a formula gets a leading `'` first (the injection guard), then the
 * cell is quoted when it holds a delimiter, a quote or a line break, with quotes doubled. A comma counts as a delimiter too,
 * and quoting alone does not help a program that splits on `,`, `;` or on lines without reading the quotes: it would meet a
 * formula at the start of the next part. So every formula character that follows one of those separators inside the cell
 * gets the `'` as well.
 */
export const cell = (value: string | number | null | undefined): string => {
    const text = value === null || value === undefined ? "" : String(value);
    const guarded = text.replaceAll(INNER_FORMULA_START, "'$&");
    const safe = FORMULA_START.test(guarded) ? `'${guarded}` : guarded;

    return /[";,\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/** The file: the byte order mark, the header and the rows, each line ended by CRLF. `delimiter` is `;` unless a reader needs another. */
export const toCsv = (header: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[], delimiter: string = DELIMITER): string =>
    `${BOM}${[header, ...rows].map((row) => row.map((value) => cell(value)).join(delimiter)).join("\r\n")}\r\n`;
