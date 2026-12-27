import type { PageResponse } from "@/lib/site-check/http-types";
import type { Basis } from "@/lib/site-check/types";

/** What the three HSTS preload rules share: reading `Strict-Transport-Security` on the start page, and the header requirements of the preload list. */

/** The `max-age` the preload list asks for, in seconds (one year). */
const PRELOAD_MIN_MAX_AGE = 31_536_000;

const PRELOAD_BASIS: Basis[] = [
    {
        kind: "guidance",
        readOn: "2026-11-28",
        reference: "HSTS preload list, submission requirements",
        referenceDe: "HSTS-Preload-Liste, Anforderungen an die Aufnahme",
        url: "https://hstspreload.org/",
    },
];

const DIGITS = /^\d+$/;

interface HstsHeader {
    includeSubDomains: boolean;
    /** Undefined when `max-age` is missing, given twice, or not a plain non-negative integer. */
    maxAge: number | undefined;
    preload: boolean;
}

const unquote = (value: string): string => {
    const trimmed = value.trim();

    return trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1).trim() : trimmed;
};

/**
 * Reads the directives of one `Strict-Transport-Security` value. Repeated headers arrive joined with a comma, and the
 * first header field is the one that counts. Directive names are matched whole and without regard to case.
 */
const parseHsts = (value: string): HstsHeader => {
    const [first = ""] = value.split(",", 1);
    const directives = first
        .split(";")
        .map((part) => part.trim())
        .filter((part) => part !== "")
        .map((part) => {
            const at = part.indexOf("=");

            return at === -1 ? { name: part.toLowerCase(), value: "" } : { name: part.slice(0, at).trim().toLowerCase(), value: unquote(part.slice(at + 1)) };
        });
    const maxAges = directives.filter((directive) => directive.name === "max-age");
    const [maxAge] = maxAges;

    return {
        includeSubDomains: directives.some((directive) => directive.name === "includesubdomains"),
        maxAge: maxAge !== undefined && maxAges.length === 1 && DIGITS.test(maxAge.value) ? Number(maxAge.value) : undefined,
        preload: directives.some((directive) => directive.name === "preload"),
    };
};

/** The header requirements of the preload list, minus `preload` itself. Returns what is missing or too small, in the directives' own names. */
const unmetRequirements = (header: HstsHeader): string[] => [
    ...(header.includeSubDomains ? [] : ["includeSubDomains"]),
    ...(header.maxAge !== undefined && header.maxAge >= PRELOAD_MIN_MAX_AGE ? [] : ["max-age"]),
];

/** The header of an HTTPS start page, with its raw value; undefined for plain HTTP or when the header is absent. */
const hstsOf = (start: PageResponse): { header: HstsHeader; value: string } | undefined => {
    const value = (start.headers["strict-transport-security"] ?? "").trim();

    return value !== "" && start.finalUrl.startsWith("https:") ? { header: parseHsts(value), value } : undefined;
};

export { hstsOf, parseHsts, PRELOAD_BASIS, unmetRequirements };
