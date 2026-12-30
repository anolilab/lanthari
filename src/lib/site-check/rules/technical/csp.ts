/**
 * Reads the Content-Security-Policy header of a response for the checks that ask whether it is enforced and whether its
 * script rules leave the usual holes open. It does not run a CSP validator: only the directives that decide whether a
 * script may run inline or be evaluated are inspected.
 */

interface CspPolicy {
    directives: Map<string, string[]>;
    isReportOnly: boolean;
}

const INTOKENS = /\s+/u;

const parseOne = (value: string, isReportOnly: boolean): CspPolicy => {
    const directives = new Map<string, string[]>();

    // Commas separate multiple policies in one header value; a second policy is read as more directives.
    for (const part of value.split(",")) {
        for (const directive of part.split(";")) {
            const tokens = directive
                .trim()
                .split(INTOKENS)
                .filter((token) => token !== "");

            if (tokens.length > 0) {
                const name = tokens[0]?.toLowerCase() ?? "";

                if (!directives.has(name)) {
                    directives.set(name, tokens.slice(1));
                }
            }
        }
    }

    return { directives, isReportOnly };
};

/** The directives of the enforcing and of any report-only policy. Multiple headers arrive joined by commas. */
const cspPolicies = (header: string | undefined, reportOnly: string | undefined): CspPolicy[] => {
    const policies: CspPolicy[] = [];

    if (header !== undefined && header.trim() !== "") {
        policies.push(parseOne(header, false));
    }

    if (reportOnly !== undefined && reportOnly.trim() !== "") {
        policies.push(parseOne(reportOnly, true));
    }

    return policies;
};

const isNonceOrHash = (token: string): boolean => /^'(?:nonce|sha256|sha384|sha512)-/iu.test(token);

/** The list of script sources a policy effectively applies: script-src-elem, then script-src, then default-src. */
const scriptSources = (policy: CspPolicy): string[] | undefined =>
    policy.directives.get("script-src-elem") ?? policy.directives.get("script-src") ?? policy.directives.get("default-src");

/**
 * The weak or missing defaults of a policy, as short codes for the message, or an empty list for a policy that is
 * enforced and does not show the inspected holes.
 */
const problemsOf = (policy: CspPolicy): string[] => {
    if (policy.isReportOnly) {
        return ["report-only"];
    }

    const sources = scriptSources(policy);

    if (sources === undefined) {
        return ["no-script-src"];
    }

    const lowered = sources.map((source) => source.toLowerCase());
    const problems: string[] = [];

    if (lowered.includes("'unsafe-inline'") && !lowered.some(isNonceOrHash)) {
        problems.push("'unsafe-inline'");
    }

    if (lowered.includes("'unsafe-eval'")) {
        problems.push("'unsafe-eval'");
    }

    if (lowered.includes("*")) {
        problems.push("*");
    }

    return problems;
};

export { cspPolicies, problemsOf };
export type { CspPolicy };
