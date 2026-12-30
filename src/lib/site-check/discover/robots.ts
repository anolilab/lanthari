/**
 * The Allow and Disallow rules of a robots.txt that apply to the check, as a test on a page address.
 *
 * The group that names the check's user agent applies alone; the group for every agent (`*`) applies only when no group
 * names the check (RFC 9309, 2.2.1). Within the rules, the longest matching pattern decides and Allow wins a tie, as in RFC
 * 9309. `*` in a pattern matches any characters and `$` at its end anchors it to the end of the path.
 *
 * A robots.txt is the site's own input, so what reading it may cost is bounded three ways: a group keeps its first
 * `MAX_RULES` rules, a pattern is at most `MAX_PATTERN_LENGTH` long and an address is matched on its first `MAX_PATH_LENGTH`
 * characters, and one test makes at most `MAX_MATCHES` comparisons of a pattern with an address and spends at most `MAX_WORK` in
 * all, where each pattern costs one for every part between its stars and one more for every 32 characters of the part. Past
 * either cap it answers "not allowed": a page the check cannot clear is not read. A tester of an uncapped file also has `MAX_TOTAL_WORK` for all its tests together.
 */

const MAX_PATTERN_LENGTH = 256;
const MAX_RULES = 100;
const MAX_PATH_LENGTH = 512;
/** Comparisons of one pattern with one address, over all addresses one test is asked about. 10,000 addresses against 100 rules fit twice over. */
const MAX_MATCHES = 2_000_000;

/**
 * What one test may spend on all the addresses it is asked about: a pattern costs one for each part between its stars, because
 * each part is a search of the path, and one more for every 32 characters of a part, because a longer part is a longer search. The usual file (some dozens of rules with a star or two) clears 10,000 addresses many times
 * over; one built to be slow runs out after a few seconds of work at most.
 */
const MAX_WORK = 10_000_000;

/**
 * What one tester of an uncapped file (the strict check, one per robots.txt) may spend over all the tests it is ever asked for. Every test has the budget of `MAX_WORK` of its own, so
 * a body cap alone would bound one test and not how many tests the check runs: a page of 100,000 anchors asks for 100,000 tests, on a thread nothing can pre-empt. A test is charged what
 * its rules cost (`cost`) and, for each part of a rule after the first, one more for every 32 characters of the path, because that part is a search of the whole path.
 * Measured on this code, a file of 140,000 rules `/*zq` against a path of 511 characters costs 2.8 million a test and takes 0.8 s; a file of 116,000 plain rules costs 0.23 million and 2.4 ms. So the budget is
 * about 12 seconds of the worst file (14 tests), and under half a second of a file of plain rules. The usual file (a few hundred rules, a path of 50 characters) costs about 1,500 a test, so 10,000 addresses cost 15 million, well under this.
 */
const MAX_TOTAL_WORK = 40_000_000;

interface Rule {
    allow: boolean;
    /** The pattern ended in `$`: it must reach the end of the path. */
    isAnchored: boolean;
    /** The length of the pattern as written: the longest match decides. */
    length: number;
    /** The pattern cut at its `*`, once, so matching does not split it again for every address. */
    parts: string[];
}

const LINE_BREAK = /\r?\n/;

/**
 * Whether a path matches a pattern in which `*` stands for any characters. The parts between the stars are looked for one
 * after the other, each at the earliest place after the one before, which finds a match whenever there is one and never
 * backtracks, so the work is bounded by the length of the path times the length of the pattern. A path that was cut at the
 * length limit does not end where it is cut: it matches no pattern that must end the path.
 */
const isMatch = (path: string, { isAnchored, parts }: Rule, isCut: boolean): boolean => {
    const [first = "", ...rest] = parts;

    if (!path.startsWith(first)) {
        return false;
    }

    const last = rest.pop();

    if (last === undefined) {
        return !isAnchored || (!isCut && path === first);
    }

    let position = first.length;

    for (const part of rest) {
        const found = path.indexOf(part, position);

        if (found === -1) {
            return false;
        }

        position = found + part.length;
    }

    if (isAnchored) {
        return !isCut && path.length - last.length >= position && path.endsWith(last);
    }

    return path.includes(last, position);
};

const ruleOf = (isAllow: boolean, value: string): Rule => {
    const isAnchored = value.endsWith("$");
    const body = isAnchored ? value.slice(0, -1) : value;

    return { allow: isAllow, isAnchored, length: value.length, parts: body.split("*") };
};

/** The usage preference lines a group carries (`Content-Signal`, `Content-Usage`), as written after the colon. */
interface UsageLine {
    name: "content-signal" | "content-usage";
    value: string;
}

interface Group {
    agents: string[];
    rules: Rule[];
    usage: UsageLine[];
}

/** A group keeps its first lines of this kind, as it keeps its first rules, and the file as a whole gives no more than this either. */
const MAX_USAGE_LINES = 20;

/** The name (lower case) and value of one line of a robots.txt, without its comment: one pair, or none for a line that is no directive. */
const directiveOf = (raw: string): [string, string][] => {
    const hash = raw.indexOf("#");
    const line = (hash === -1 ? raw : raw.slice(0, hash)).trim();
    const colon = line.indexOf(":");

    return colon === -1 ? [] : [[line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()]];
};

/** The directives of a robots.txt as name and value pairs, comments removed. The name is lower case. */
const robotsDirectives = (robots: string): [string, string][] => robots.split(LINE_BREAK).flatMap((raw) => directiveOf(raw));

const parseGroups = (robots: string, isUncapped: boolean): Group[] => {
    const groups: Group[] = [];
    let current: Group | undefined;
    let isCollectingAgents = false;

    for (const [name, value] of robotsDirectives(robots)) {
        if (name === "user-agent") {
            if (!isCollectingAgents || current === undefined) {
                current = { agents: [], rules: [], usage: [] };
                groups.push(current);
            }

            current.agents.push(value.toLowerCase());
        } else if (
            value !== "" &&
            current !== undefined &&
            (isUncapped || (current.rules.length < MAX_RULES && value.length <= MAX_PATTERN_LENGTH)) &&
            (name === "allow" || name === "disallow")
        ) {
            // An empty Disallow allows everything and an empty Allow says nothing: neither is a rule.
            current.rules.push(ruleOf(name === "allow", value));
        } else if (value !== "" && current !== undefined && current.usage.length < MAX_USAGE_LINES && (name === "content-signal" || name === "content-usage")) {
            current.usage.push({ name, value });
        }

        isCollectingAgents = name === "user-agent";
    }

    return groups;
};

/** The agent token of a user agent such as `LanthariSiteCheck/1.0`: the product name, lower case. */
const agentToken = (userAgent: string): string => (userAgent.split("/", 1)[0] ?? userAgent).trim().toLowerCase();

/** The name the check went by before it was renamed: a robots.txt group written for it still binds the check. */
const FORMER_AGENT_TOKENS: readonly string[] = ["anolilabsitecheck"];

/**
 * Builds the test for one robots.txt and one user agent. The test takes a path with its query (`/a/b?c=d`) and says whether the
 * check may read it. A missing robots.txt is `isEverythingAllowed`, an unreadable one `isNothingAllowed`.
 *
 * The caps above fail open for the rules they cut: a rule past the first `MAX_RULES` of a group, or one with a longer pattern, is not read, so the page it closes is allowed.
 * A check that must not read what the file closes passes `isUncapped`: every rule counts, and the work budget alone bounds what the file may cost (past it nothing is allowed).
 */
const robotsAllows = (robots: string, userAgent: string, { isUncapped = false }: { isUncapped?: boolean } = {}): ((pathWithQuery: string) => boolean) => {
    const tokens = new Set([agentToken(userAgent), ...FORMER_AGENT_TOKENS]);
    const groups = parseGroups(robots, isUncapped);
    const named = groups.filter((group) => group.agents.some((agent) => tokens.has(agent)));
    // The groups of one agent name add up; the `*` groups count only when nothing names the check.
    const rules = (named.length > 0 ? named : groups.filter((group) => group.agents.includes("*"))).flatMap((group) => group.rules);
    const cost = rules.reduce((sum, rule) => sum + rule.parts.reduce((inner, part) => inner + 1 + Math.ceil(part.length / 32), 0), 0);
    let matches = 0;
    let work = 0;
    // Every part of a rule after its first is a search of the path.
    const searches = rules.reduce((sum, rule) => sum + rule.parts.length - 1, 0);
    let totalWork = 0;

    return (pathWithQuery) => {
        // Every test of an uncapped file has a budget of its own: a file with a few hundred ordinary rules would otherwise spend a shared one on the first pages and then close every page after
        // them. The body cap bounds the file, so one test cannot exceed that; past it, as ever, nothing is allowed. All the tests together have `MAX_TOTAL_WORK`, and past it nothing is allowed either.
        if (isUncapped) {
            totalWork += cost + searches * Math.ceil(Math.min(pathWithQuery.length, MAX_PATH_LENGTH) / 32);

            if (totalWork > MAX_TOTAL_WORK) {
                return false;
            }

            matches = 0;
            work = 0;
        }

        const isCut = pathWithQuery.length > MAX_PATH_LENGTH;
        const path = pathWithQuery.slice(0, MAX_PATH_LENGTH);

        matches += rules.length;
        work += cost;

        if (matches > MAX_MATCHES || work > MAX_WORK) {
            return false;
        }

        let longest = -1;
        let isAllowed = true;

        for (const rule of rules) {
            if (rule.length < longest || !isMatch(path, rule, isCut)) {
                continue;
            }

            // A longer pattern decides; at the same length Allow wins.
            isAllowed = rule.length > longest ? rule.allow : isAllowed || rule.allow;
            longest = rule.length;
        }

        return isAllowed;
    };
};

/**
 * The usage preference lines (`Content-Signal` and `Content-Usage`) of the groups that name every agent (`*`): a statement for all crawlers, and the only one the check takes as the site's own.
 * A group that names a crawler gives that crawler's preference and is left out.
 */
const robotsUsageLines = (robots: string): UsageLine[] =>
    parseGroups(robots, false)
        .filter((group) => group.agents.includes("*"))
        .flatMap((group) => group.usage)
        .slice(0, MAX_USAGE_LINES);

/** True when a group of the file names this crawler token: an explicit statement about it, which the group for every agent (`*`) is not. */
const robotsNamesAgent = (robots: string, token: string): boolean => {
    const wanted = agentToken(token);

    return parseGroups(robots, false).some((group) => group.agents.includes(wanted));
};

/** Whether a path matches a pattern written as in a robots.txt (`*` for any characters, `$` for the end): the way the TDM reservation file matches its locations. */
const matchesPathPattern = (pattern: string, path: string): boolean =>
    path.length <= MAX_PATH_LENGTH && pattern.length <= MAX_PATTERN_LENGTH && isMatch(path, ruleOf(true, pattern), false);

const isEverythingAllowed = (): boolean => true;

/** For a robots.txt that could not be read: a server error or no answer means the whole site is off limits (RFC 9309, 2.3.1.4). */
const isNothingAllowed = (): boolean => false;

/** Whether the check may read this address, by the robots test of its site. An address that is not a URL is not allowed. */
const isAllowedUrl = (isPathAllowed: (pathWithQuery: string) => boolean, url: string): boolean => {
    if (!URL.canParse(url)) {
        return false;
    }

    const { pathname, search } = new URL(url);

    return isPathAllowed(`${pathname}${search}`);
};

export type { UsageLine };
export {
    agentToken,
    isAllowedUrl,
    isEverythingAllowed,
    isNothingAllowed,
    matchesPathPattern,
    MAX_MATCHES,
    MAX_RULES,
    MAX_TOTAL_WORK,
    MAX_WORK,
    robotsAllows,
    robotsDirectives,
    robotsNamesAgent,
    robotsUsageLines,
};
