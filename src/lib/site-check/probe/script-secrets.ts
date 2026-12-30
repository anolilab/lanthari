/**
 * Constants and address helpers of the probe that reads same-origin scripts for credential patterns and reachable
 * source maps. Pure, so the limits and address rules are tested without a network.
 */

/** The time the script probe may take at most (it shares the check's probe window with the other probes). */
const SCRIPT_PROBE_BUDGET_MS = 4000;
/** The longest a single script or map request may take. */
const SCRIPT_PROBE_REQUEST_MS = 3500;
/** Requests in flight to the site. */
const SCRIPT_PROBE_CONCURRENCY = 3;
/** How many same-origin script files are read, and how many source maps are asked for. */
const MAX_SCRIPTS = 8;
const MAX_MAPS = 5;
/** The most bytes read of a script or of a source map. */
const MAX_SCRIPT_BYTES = 262_144;
const MAX_MAP_BYTES = 1_048_576;

const SOURCE_MAP_COMMENT = /(?:\/\/|\/\*)[#@]\s*sourceMappingURL=([^\s'"*]+)/gu;

/** The absolute address when it resolves to the same origin as `base` over http(s), or undefined for another host or an invalid address. */
const sameOriginUrl = (address: string, base: string): string | undefined => {
    try {
        const url = new URL(address, base);
        const baseUrl = new URL(base);

        return url.origin === baseUrl.origin && (url.protocol === "https:" || url.protocol === "http:") ? url.href : undefined;
    } catch {
        return undefined;
    }
};

/**
 * The source map addresses a script names in a `sourceMappingURL` comment, resolved against the script address. A
 * `data:` map is inline and not a separate file; another host is not asked. At most the last comment counts, as in
 * browsers; more than one distinct address is not expected.
 */
const sourceMapReferences = (scriptUrl: string, text: string): string[] => {
    let found: string | undefined;

    for (const match of text.matchAll(SOURCE_MAP_COMMENT)) {
        found = match[1];
    }

    if (found === undefined || found.startsWith("data:")) {
        return [];
    }

    const resolved = sameOriginUrl(found, scriptUrl);

    return resolved === undefined ? [] : [resolved];
};

/** The traditional source map address next to a script: its path plus `.map`, without query or fragment. */
const derivedMapUrl = (scriptUrl: string, base: string): string | undefined => {
    const same = sameOriginUrl(scriptUrl, base);

    if (same === undefined) {
        return undefined;
    }

    const url = new URL(same);

    url.pathname = `${url.pathname}.map`;
    url.search = "";
    url.hash = "";

    return url.href;
};

/** True when the text is a source map JSON object: a version number and a non-empty `sources` array. No content is kept. */
const isSourceMap = (text: string): boolean => {
    try {
        const value: unknown = JSON.parse(text);

        if (typeof value !== "object" || value === null) {
            return false;
        }

        const map = value as { sources?: unknown; version?: unknown };

        return typeof map.version === "number" && Array.isArray(map.sources) && map.sources.length > 0;
    } catch {
        return false;
    }
};

export {
    derivedMapUrl,
    isSourceMap,
    MAX_MAP_BYTES,
    MAX_MAPS,
    MAX_SCRIPT_BYTES,
    MAX_SCRIPTS,
    SCRIPT_PROBE_BUDGET_MS,
    sameOriginUrl,
    SCRIPT_PROBE_CONCURRENCY,
    SCRIPT_PROBE_REQUEST_MS,
    sourceMapReferences,
};
