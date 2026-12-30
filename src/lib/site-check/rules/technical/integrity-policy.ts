import type { Basis } from "@/lib/site-check/types";

/** What the two Integrity-Policy rules share: reading the header, and the sources it rests on. */

const INTEGRITY_BASIS: Basis[] = [
    {
        kind: "guidance",
        readOn: "2026-11-28",
        reference: "Subresource Integrity, section 3.8 Integrity-Policy",
        referenceDe: "Subresource Integrity, Abschnitt 3.8 Integrity-Policy",
        url: "https://www.w3.org/TR/sri-2/#integrity-policy-section",
    },
    {
        kind: "guidance",
        readOn: "2026-11-28",
        reference: "MDN, Integrity-Policy header",
        referenceDe: "MDN, Header Integrity-Policy",
        url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Integrity-Policy",
    },
];

const DESTINATIONS = /(?:^|[\s,])blocked-destinations\s*=\s*\(([^)]*)\)/g;
const WHITESPACE = /\s+/;

/**
 * The tokens inside `blocked-destinations=(...)` of an `Integrity-Policy` value. The header is a structured field
 * dictionary, so the key and its tokens are matched as written (lower case). Repeated headers arrive joined with a comma
 * and their lists are merged.
 */
const blockedDestinations = (value: string): string[] => [
    ...new Set(
        Array.from(value.matchAll(DESTINATIONS), (match) => (match[1] ?? "").split(WHITESPACE))
            .flat()
            .filter((token) => token !== ""),
    ),
];

export { blockedDestinations, INTEGRITY_BASIS };
