import { createHash } from "node:crypto";

import { matchesPathPattern } from "@/lib/site-check/discover/robots";
import type { AiFileFacts, AiFileKind, AiProbedFile, NotRunReason, PageResponse } from "@/lib/site-check/http-types";
import type { Answer } from "@/lib/site-check/probe/exposed-files";
import { isChallengeResponse } from "@/lib/site-check/scan/refusal";

/**
 * The requests a check of a verified domain makes to see what a site offers AI assistants and agents, and how an answer to each is judged: the `llms.txt`, the start page asked
 * for Markdown (`Accept: text/markdown`), the file of the text and data mining reservation (`/.well-known/tdmrep.json`), the well-known files of the standards for agents (`AGENT_FILES`), those of the
 * two commerce protocols for a shop (`SHOP_FILES`) and up to three skill files of an index. An answer is reduced to a verdict at once, and only the verdict
 * (an enum and a few facts, never a byte of the answer) leaves this module. `ai-files.server.ts` makes the requests.
 *
 * A JSON file of the standards for agents is judged in this order: a refusal, a limit, a challenge page and a server error are not tested; a redirect (never followed), any other status, a media type that is
 * not JSON, an HTML page and the site's page for a missing address are no file; a body cut at the cap, or nested deeper than a standard's document is, is not tested; a body that starts like JSON and does not
 * parse is wrong; JSON that is no object, or an object with none of the members the standard names for itself (an error object, `{}`), is no file; a member the standard requires that is missing is wrong.
 *
 * What counts as no file: an answer that is not 200 (404 and the like), a page of HTML, and the page the site gives for an address that does not exist (a soft 404), because many sites
 * answer 200 for every path. What is not tested: a refusal (401, 403), a rate limit, a server error, a challenge page of a firewall, and a redirect (which is not followed; one to the page
 * the site sends every missing address to is no file, `ai-files.server.ts`).
 */

/** The first bytes kept of the `llms.txt` and of the answer for Markdown: enough for the heading and a link, and no more. */
const HEAD_BYTES = 2000;

/** The most a `tdmrep.json` may hold for the check to read it. A file cut at the cap is not read. */
const TDMREP_BYTES = 16_384;

const LLMS_TXT_PATH = "/llms.txt";
const TDMREP_PATH = "/.well-known/tdmrep.json";

/** The most a JSON file of the standards for agents or a skill file may hold for the check to judge it. A file cut at the cap is not judged. */
const AGENT_FILE_BYTES = 262_144;

/** The deepest nesting a document of these standards has; a file deeper than this is not read (it would cost a parser more than any real document does). */
const MAX_JSON_DEPTH = 40;

/** How many entries of a skills index are looked at, how many skill files are fetched for their digest, and the longest path of one. */
const MAX_SKILL_ENTRIES = 100;
const MAX_SKILL_FILES = 3;
const MAX_SKILL_PATH = 300;

/** The schema address of the skills index version that has a digest for each skill. An index of another version (or none, which is the first draft) is not read for digests. */
const SKILLS_SCHEMA = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";

/** The most rules of a `tdmrep.json` that are kept, and the longest pattern. */
const MAX_TDM_RULES = 50;
const MAX_TDM_LOCATION = 200;

/** The address of each file asked for at a fixed path. The Markdown request goes to the start page, whose address is known only when the scan is. */
const AI_FILES: ReadonlyArray<{ kind: "llms-txt" | "tdmrep"; path: string }> = [
    { kind: "llms-txt", path: LLMS_TXT_PATH },
    { kind: "tdmrep", path: TDMREP_PATH },
];

const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;

interface Verdict {
    facts?: AiFileFacts | undefined;
    outcome: AiProbedFile["outcome"];
    reason?: NotRunReason | undefined;
    /** The skill files of a skills index to ask for, with the hash each states. Not kept in the result. */
    skills?: SkillRef[] | undefined;
}

/** A skill file an index lists on its own host: the address (origin and path only) and the SHA-256 the index states for it, in lower case hex. */
interface SkillRef {
    digest: string;
    url: string;
}

const notTested = (reason: NotRunReason): Verdict => {
    return { outcome: "not-tested", reason };
};

const startsWithBytes = (bytes: Buffer, expected: ReadonlyArray<number>): boolean => expected.every((value, index) => bytes[index] === value);

const isMarkup = (text: string): boolean => /^\s*</.test(text);

/** The media type of a `Content-Type` value, lower case, without its parameters. */
const mediaTypeOf = (contentType: string): string => (contentType.split(";", 1)[0] ?? "").trim().toLowerCase();

/** An answer whose first bytes are those of the site's page for an address that does not exist (the baseline the scan holds): a soft 404. */
const isSoftNotFound = (bytes: Buffer, softNotFound: Buffer | undefined): boolean =>
    softNotFound !== undefined &&
    softNotFound.length > 0 &&
    bytes.length > 0 &&
    bytes.subarray(0, softNotFound.length).equals(softNotFound.subarray(0, bytes.length));

/**
 * What the status and headers say before any body is read, for the three requests alike: a rate limit and a challenge page are not tested, and so is a refusal, which says nothing of whether
 * the file is there. Undefined when the answer is one to judge by what it holds.
 */
const gapOf = (answer: Answer, text: string): Verdict | undefined => {
    const { headers, status } = answer;

    if (status === 429 || (status === 503 && headers["retry-after"] !== undefined)) {
        return notTested("rate-limited");
    }

    const page = { body: text, finalUrl: "", headers, status, url: "" } satisfies PageResponse;

    if (isChallengeResponse(page) || headers["cf-mitigated"] === "challenge") {
        return notTested("challenge-page");
    }

    if (status === 401 || status === 403) {
        return notTested("access-refused");
    }

    return undefined;
};

/** Whether the first non-empty line of a text is a level 1 heading, as the `llms.txt` format asks (llmstxt.org: an H1 with the name of the site is the only required section). */
const startsWithHeading = (text: string): boolean => {
    const first = text.split(/\r?\n/).find((line) => line.trim() !== "");

    return first !== undefined && /^#[ \t]+\S/.test(first);
};

/** A text that shows signs of an `llms.txt`: a link in Markdown or a section of its own. A plain text message that happens to answer 200 has neither. */
const looksLikeLlmsTxt = (text: string): boolean => /\[[^\]\n]+\]\([^)\n]+\)/.test(text) || /^##[ \t]+\S/m.test(text);

/**
 * The `llms.txt`: found when the text starts with a heading, broken when it shows signs of the format and does not, absent otherwise. A redirect is not followed and is not tested, as for a
 * security.txt, which a site may serve from elsewhere.
 */
const classifyLlmsTxt = (answer: Answer, softNotFound: Buffer | undefined): Verdict => {
    const { headers, status } = answer;

    if (status >= 300 && status < 400) {
        return notTested("redirect-not-followed");
    }

    const bytes = startsWithBytes(answer.bytes, UTF8_BOM) ? answer.bytes.subarray(UTF8_BOM.length) : answer.bytes;
    const text = bytes.subarray(0, HEAD_BYTES).toString("utf8");
    const gap = gapOf(answer, text) ?? (status >= 500 ? notTested("error") : undefined);

    if (gap !== undefined) {
        return gap;
    }

    if (status !== 200 && status !== 206) {
        return { outcome: "absent" };
    }

    const mediaType = mediaTypeOf(headers["content-type"] ?? "");

    if (
        mediaType.includes("html") ||
        isMarkup(text) ||
        isSoftNotFound(answer.bytes.subarray(0, HEAD_BYTES), softNotFound) ||
        /json|xml|javascript|image|audio|video/.test(mediaType)
    ) {
        return { outcome: "absent" };
    }

    if (startsWithHeading(text)) {
        return { outcome: "found" };
    }

    return looksLikeLlmsTxt(text) ? { facts: { broken: true }, outcome: "found" } : { outcome: "absent" };
};

/** Whether the status of a request for Markdown says that request was turned down while the page itself works: a 4xx that is no refusal of the checker and no limit. A server error may be transient and is not tested. */
const isMarkdownError = (status: number): boolean => status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);

/**
 * The start page asked for with `Accept: text/markdown`: Markdown is offered when the answer says its media type is text/markdown (RFC 7763). Any other 200 (the page of HTML) is no offer. An error
 * answered to that request is a finding only for a status that says the request was refused or failed (`isMarkdownError`): a 406 is permitted by HTTP, and the check does not call it a violation.
 */
const classifyMarkdown = (answer: Answer): Verdict => {
    const { headers, status } = answer;

    if (status >= 300 && status < 400) {
        return notTested("redirect-not-followed");
    }

    const text = answer.bytes.subarray(0, HEAD_BYTES).toString("utf8");
    const gap = gapOf(answer, text);

    if (gap !== undefined) {
        return gap;
    }

    if (isMarkdownError(status)) {
        return { facts: { status }, outcome: "found" };
    }

    if (status >= 500) {
        return notTested("error");
    }

    if (status !== 200 && status !== 206) {
        return { outcome: "absent" };
    }

    return mediaTypeOf(headers["content-type"] ?? "") === "text/markdown" ? { outcome: "found" } : { outcome: "absent" };
};

/**
 * What the rules of a `tdmrep.json` say of the start page: the first rule whose `location` matches the path `/` (6.1: the most specific match is the first in sequence), when its `tdm-reservation` is 0 or 1
 * (the W3C report, 5.1: any other value is a protocol error and counts as unset). Only that value is kept, not the file's rules.
 */
const reservationOf = (value: unknown): 0 | 1 | undefined => {
    for (const entry of (value as unknown[]).slice(0, MAX_TDM_RULES)) {
        const rule = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {};
        const location = rule["location"];

        if (typeof location === "string" && location !== "" && location.length <= MAX_TDM_LOCATION && matchesPathPattern(location, "/")) {
            const reservation = rule["tdm-reservation"];

            return reservation === 0 || reservation === 1 ? reservation : undefined;
        }
    }

    return undefined;
};

/**
 * The `tdmrep.json` of the origin (the W3C TDM Reservation Protocol report, 6.1). A file cut at the cap says nothing the check can read and is not tested; one that is no JSON array is no file. A redirect is not followed (the report allows redirects to the file) and is not tested.
 */
const classifyTdmrep = (answer: Answer, softNotFound: Buffer | undefined): Verdict => {
    const { headers, status } = answer;

    if (status >= 300 && status < 400) {
        return notTested("redirect-not-followed");
    }

    const bytes = startsWithBytes(answer.bytes, UTF8_BOM) ? answer.bytes.subarray(UTF8_BOM.length) : answer.bytes;
    const text = bytes.toString("utf8");
    const gap = gapOf(answer, text.slice(0, HEAD_BYTES)) ?? (status >= 500 ? notTested("error") : undefined);

    if (gap !== undefined) {
        return gap;
    }

    if (status !== 200) {
        return { outcome: "absent" };
    }

    if (mediaTypeOf(headers["content-type"] ?? "").includes("html") || isMarkup(text) || isSoftNotFound(answer.bytes.subarray(0, HEAD_BYTES), softNotFound)) {
        return { outcome: "absent" };
    }

    if (answer.truncated) {
        return notTested("truncated");
    }

    // The report says the file is a JSON array of rules (6.1): any other answer with status 200 is no tdmrep.json.
    try {
        const parsed: unknown = JSON.parse(text);

        const reservation = Array.isArray(parsed) ? reservationOf(parsed) : undefined;

        return Array.isArray(parsed) ? { facts: reservation === undefined ? {} : { reservation }, outcome: "found" } : { outcome: "absent" };
    } catch {
        return { outcome: "absent" };
    }
};

type JsonKind = "acp" | "agent-card" | "ai-catalog" | "api-catalog" | "oauth-resource" | "oauth-server" | "skills-index" | "ucp";

/** A member of a document that a standard requires, by its path (`protocol.name`) and the JSON type it has. */
interface Member {
    path: string;
    type: "array" | "object" | "string";
}

/**
 * What the check knows of one JSON file of a standard: where it is, the `Accept` header that asks for it, the members the standard names for itself (an answer with none of them is not a file of that
 * standard: a JSON error object or an empty one is what many sites answer for any address), and the members it requires.
 */
interface JsonStandard {
    accept: string;
    kind: JsonKind;
    path: string;
    recognises: ReadonlyArray<string>;
    required: ReadonlyArray<Member>;
}

const JSON_ACCEPT = "application/json, */*;q=0.1";

/**
 * The well-known files of the standards for agents that every verified site is asked for, each read at its own source on 2026-12-23. API catalogue: RFC 9727, 2 and 4.2 (`/.well-known/api-catalog`, a
 * linkset, whose top-level member `linkset` is an array, RFC 9264, 4.2.1). Authorization server metadata: RFC 8414, 2 and 3 (`issuer` and `response_types_supported` are the members that are required
 * without a condition). Protected resource metadata: RFC 9728, 2 and 3 (`resource`). AI catalogue: the specification of the Agent-Card project, release candidate 0.9, which the MCP server cards of SEP-2127
 * are found by (`/.well-known/ai-catalog.json`, `specVersion` and `entries`). A2A agent card: the A2A specification, 1.0.0 and 0.3.0, section on discovery and the AgentCard object: the members that both versions
 * require. Agent skills index: the discovery draft 0.2.0 (`/.well-known/agent-skills/index.json`), whose index needs a `skills` array.
 */
const AGENT_FILES: ReadonlyArray<JsonStandard> = [
    {
        accept: "application/linkset+json, application/json;q=0.9, */*;q=0.1",
        kind: "api-catalog",
        path: "/.well-known/api-catalog",
        recognises: ["linkset"],
        required: [{ path: "linkset", type: "array" }],
    },
    {
        accept: JSON_ACCEPT,
        kind: "oauth-server",
        path: "/.well-known/oauth-authorization-server",
        recognises: ["issuer", "authorization_endpoint", "token_endpoint", "response_types_supported", "grant_types_supported"],
        required: [
            { path: "issuer", type: "string" },
            { path: "response_types_supported", type: "array" },
        ],
    },
    {
        accept: JSON_ACCEPT,
        kind: "oauth-resource",
        path: "/.well-known/oauth-protected-resource",
        recognises: ["resource", "authorization_servers", "bearer_methods_supported", "resource_documentation"],
        required: [{ path: "resource", type: "string" }],
    },
    {
        accept: JSON_ACCEPT,
        kind: "ai-catalog",
        path: "/.well-known/ai-catalog.json",
        recognises: ["specVersion", "entries"],
        required: [
            { path: "specVersion", type: "string" },
            { path: "entries", type: "array" },
        ],
    },
    {
        accept: JSON_ACCEPT,
        kind: "agent-card",
        path: "/.well-known/agent-card.json",
        recognises: ["skills", "capabilities", "supportedInterfaces", "defaultInputModes", "defaultOutputModes"],
        required: [
            { path: "name", type: "string" },
            { path: "description", type: "string" },
            { path: "version", type: "string" },
            { path: "capabilities", type: "object" },
            { path: "defaultInputModes", type: "array" },
            { path: "defaultOutputModes", type: "array" },
            { path: "skills", type: "array" },
        ],
    },
    {
        accept: JSON_ACCEPT,
        kind: "skills-index",
        path: "/.well-known/agent-skills/index.json",
        recognises: ["skills"],
        required: [{ path: "skills", type: "array" }],
    },
];

/**
 * The files of the two commerce protocols, asked for only when the check has recognised a shop. UCP: the business profile at `/.well-known/ucp` (specification overview, "Profile Structure": the member `ucp`
 * with `version` and `services`; the releases from 2026-04-08 also require `payment_handlers`, the first two releases, 2026-01-11 and 2026-01-23, do not, so a profile of those is not called wrong for lacking it). ACP: the discovery document at `/.well-known/acp.json` (the schema of the release 2026-04-17, `DiscoveryResponse` and the objects it names).
 */
const SHOP_FILES: ReadonlyArray<JsonStandard> = [
    {
        accept: JSON_ACCEPT,
        kind: "ucp",
        path: "/.well-known/ucp",
        recognises: ["ucp"],
        required: [
            { path: "ucp", type: "object" },
            { path: "ucp.version", type: "string" },
            { path: "ucp.services", type: "object" },
        ],
    },
    {
        accept: JSON_ACCEPT,
        kind: "acp",
        path: "/.well-known/acp.json",
        recognises: ["protocol", "api_base_url", "transports"],
        required: [
            { path: "protocol", type: "object" },
            { path: "protocol.name", type: "string" },
            { path: "protocol.version", type: "string" },
            { path: "protocol.supported_versions", type: "array" },
            { path: "api_base_url", type: "string" },
            { path: "transports", type: "array" },
            { path: "capabilities", type: "object" },
            { path: "capabilities.services", type: "array" },
        ],
    },
];

/** The kinds of the files the check asks for beyond the three of the first probe, in the order they are asked for. */
const JSON_STANDARDS: ReadonlyArray<JsonStandard> = [...AGENT_FILES, ...SHOP_FILES];

/** A media type that says JSON: `application/json` and any `+json` type (`application/linkset+json`). */
const isJsonMedia = (mediaType: string): boolean => /^application\/(?:[\w.-]+\+)?json$/.test(mediaType);

/** Whether the text nests deeper than `limit` brackets, read once without building anything. */
const isDeeperThan = (text: string, limit: number): boolean => {
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (const char of text) {
        if (inString) {
            if (escaped) {
                escaped = false;
            } else if (char === "\\") {
                escaped = true;
            } else if (char === '"') {
                inString = false;
            }
        } else if (char === '"') {
            inString = true;
        } else if (char === "{" || char === "[") {
            depth += 1;

            if (depth > limit) {
                return true;
            }
        } else if ((char === "}" || char === "]") && depth > 0) {
            depth -= 1;
        }
    }

    return false;
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The member at a path of own properties (`protocol.name`), or undefined. A path never reaches into the prototype. */
const memberAt = (document: Record<string, unknown>, path: string): unknown => {
    let value: unknown = document;

    for (const name of path.split(".")) {
        if (!isObject(value) || !Object.hasOwn(value, name)) {
            return undefined;
        }

        value = value[name];
    }

    return value;
};

const hasType = (value: unknown, type: Member["type"]): boolean => {
    if (type === "array") {
        return Array.isArray(value);
    }

    return type === "string" ? typeof value === "string" && value !== "" : isObject(value);
};

/** The first member the standard requires that the document lacks (or has in another JSON type), by the standard's own name for it. */
const missingMember = (document: Record<string, unknown>, required: ReadonlyArray<Member>): string | undefined =>
    required.find((member) => !hasType(memberAt(document, member.path), member.type))?.path;

/**
 * Whether the value of `issuer` or `resource` agrees with the address the file was requested at. An issuer must be identical to the identifier the well-known address was made from (RFC 8414, 3.3): for a file
 * at the root that is the origin, with or without the closing slash, no query and no fragment. A resource must be the same (RFC 9728, 3.3), but a resource with a path may also be described at the root when the
 * file was found through the `resource_metadata` of a `WWW-Authenticate` answer, which the check does not know, so only another origin counts as not agreeing.
 */
const agrees = (value: unknown, origin: string, isStrict: boolean): boolean => {
    if (typeof value !== "string" || value.length > 2048) {
        return false;
    }

    const url = URL.parse(value);

    if (url === null || url.origin !== origin) {
        return false;
    }

    return !isStrict || (url.pathname === "/" && !value.includes("?") && !value.includes("#"));
};

/** The members of a skills index of the version with digests that an entry needs, and what is read of each entry. */
const SKILL_ENTRY_MEMBERS = ["name", "type", "description", "url", "digest"] as const;

/** The skill file an entry lists, when it is a `skill-md` on the host of the index with a digest in the stated format: origin and path only, never a query or credentials. */
const skillRefOf = (entry: Record<string, unknown>, indexUrl: string): SkillRef | undefined => {
    const { digest, type, url } = entry;
    const match = typeof digest === "string" ? /^sha256:([\da-f]{64})$/i.exec(digest) : null;

    if (type !== "skill-md" || match === null || typeof url !== "string" || url.length > 600) {
        return undefined;
    }

    const target = URL.parse(url, indexUrl);

    if (
        target === null ||
        target.protocol !== "https:" ||
        target.origin !== new URL(indexUrl).origin ||
        target.username !== "" ||
        target.password !== "" ||
        target.search !== "" ||
        target.hash !== "" ||
        target.pathname.length > MAX_SKILL_PATH
    ) {
        return undefined;
    }

    return { digest: (match[1] ?? "").toLowerCase(), url: `${target.origin}${target.pathname}` };
};

/**
 * What an index of the version with digests holds: the first entry that lacks a member the draft requires of each skill (named `skills[].<member>`), or else the skill files to check, at most three, in the
 * order of the index. Only the first entries are read, so an index with thousands costs no more.
 */
const readSkills = (document: Record<string, unknown>, indexUrl: string): { field: string } | { skills: SkillRef[] } => {
    const skills: SkillRef[] = [];

    for (const entry of (document["skills"] as unknown[]).slice(0, MAX_SKILL_ENTRIES)) {
        const item = isObject(entry) ? entry : {};
        const missing = SKILL_ENTRY_MEMBERS.find((name) => typeof item[name] !== "string" || item[name] === "");

        if (missing !== undefined) {
            return { field: `skills[].${missing}` };
        }

        const ref = skillRefOf(item, indexUrl);

        if (ref !== undefined && skills.length < MAX_SKILL_FILES && !skills.some((known) => known.url === ref.url)) {
            skills.push(ref);
        }
    }

    return { skills };
};

/** Whether a redirect leads to another host (not counting a `www.` twin): only that is worth a note, since a redirect to another page of the site (a trailing slash, the page every missing address goes to) says nothing. */
const leavesHost = (location: string | undefined, base: string): boolean => {
    const target = location === undefined ? null : URL.parse(location, base);
    const bare = (host: string): string => host.replace(/^www\./, "");

    return target !== null && bare(target.hostname) !== bare(new URL(base).hostname);
};

/** Where a JSON file was asked for: the origin the verdict compares an identifier with, and the address of the file itself. */
interface Asked {
    origin: string;
    url: string;
}

/**
 * A JSON file of the standards for agents (`AGENT_FILES`, `SHOP_FILES`), judged in the order the header of this module states. Found is the file, valid or wrong (`facts.invalid`).
 */
const classifyJson = (standard: JsonStandard, answer: Answer, softNotFound: Buffer | undefined, asked: Asked): Verdict => {
    const { headers, status } = answer;

    if (status >= 300 && status < 400) {
        return leavesHost(headers.location, asked.url) ? { facts: { redirect: true }, outcome: "absent" } : { outcome: "absent" };
    }

    const bytes = startsWithBytes(answer.bytes, UTF8_BOM) ? answer.bytes.subarray(UTF8_BOM.length) : answer.bytes;
    const text = bytes.toString("utf8");
    const gap = gapOf(answer, text.slice(0, HEAD_BYTES)) ?? (status >= 500 ? notTested("error") : undefined);

    if (gap !== undefined) {
        return gap;
    }

    if (
        status !== 200 ||
        !isJsonMedia(mediaTypeOf(headers["content-type"] ?? "")) ||
        text.trim() === "" ||
        isMarkup(text) ||
        isSoftNotFound(answer.bytes.subarray(0, HEAD_BYTES), softNotFound)
    ) {
        return { outcome: "absent" };
    }

    if (answer.truncated) {
        return notTested("truncated");
    }

    if (isDeeperThan(text, MAX_JSON_DEPTH)) {
        return notTested("malformed");
    }

    let document: unknown;

    try {
        document = JSON.parse(text);
    } catch {
        // Only the fact that it does not parse is kept: the parser's message quotes the body.
        return /^\s*[[{]/.test(text) ? { facts: { invalid: "not-json" }, outcome: "found" } : { outcome: "absent" };
    }

    if (!isObject(document) || !standard.recognises.some((name) => Object.hasOwn(document, name))) {
        return { outcome: "absent" };
    }

    const field = missingMember(document, standard.required);

    if (field !== undefined) {
        return { facts: { field, invalid: "member" }, outcome: "found" };
    }

    if (standard.kind === "oauth-server" || standard.kind === "oauth-resource") {
        const member = standard.kind === "oauth-server" ? "issuer" : "resource";

        return agrees(document[member], asked.origin, member === "issuer") ? { outcome: "found" } : { facts: { mismatch: member }, outcome: "found" };
    }

    if (standard.kind === "skills-index" && document["$schema"] === SKILLS_SCHEMA) {
        const read = readSkills(document, asked.url);

        return "field" in read ? { facts: { field: read.field, invalid: "member" }, outcome: "found" } : { outcome: "found", skills: read.skills };
    }

    return { outcome: "found" };
};

/**
 * A skill file an index lists, judged by the SHA-256 of its bytes against the digest the index states (the discovery draft, "Integrity and Verification": the hash of the raw bytes of the file). A file that
 * is not there, an HTML page and the site's page for a missing address are no file to compare; one cut at the cap cannot be hashed and is not tested.
 */
const classifySkillFile = (answer: Answer, softNotFound: Buffer | undefined, digest: string): Verdict => {
    const { headers, status } = answer;

    if (status >= 300 && status < 400) {
        return { outcome: "absent" };
    }

    const text = answer.bytes.subarray(0, HEAD_BYTES).toString("utf8");
    const gap = gapOf(answer, text) ?? (status >= 500 ? notTested("error") : undefined);

    if (gap !== undefined) {
        return gap;
    }

    if (
        status !== 200 ||
        mediaTypeOf(headers["content-type"] ?? "").includes("html") ||
        isMarkup(text) ||
        isSoftNotFound(answer.bytes.subarray(0, HEAD_BYTES), softNotFound)
    ) {
        return { outcome: "absent" };
    }

    if (answer.truncated) {
        return notTested("truncated");
    }

    return createHash("sha256").update(answer.bytes).digest("hex") === digest ? { outcome: "found" } : { facts: { digest: "mismatch" }, outcome: "found" };
};

/** What an answer to a request of the probe says, by the kind of the request. `softNotFound` is the first bytes of the site's page for an address that does not exist; `asked` says where a JSON file was asked for, and `digest` is the hash a skill file must have. */
const classifyAiFile = (kind: AiFileKind, answer: Answer, softNotFound?: Buffer, asked?: Asked, digest?: string): Verdict => {
    if (kind === "markdown") {
        return classifyMarkdown(answer);
    }

    if (kind === "llms-txt") {
        return classifyLlmsTxt(answer, softNotFound);
    }

    if (kind === "tdmrep") {
        return classifyTdmrep(answer, softNotFound);
    }

    if (kind === "skill-file") {
        return classifySkillFile(answer, softNotFound, digest ?? "");
    }

    const standard = JSON_STANDARDS.find((candidate) => candidate.kind === kind);

    return standard === undefined || asked === undefined ? { outcome: "absent" } : classifyJson(standard, answer, softNotFound, asked);
};

export type { Asked, JsonStandard, SkillRef, Verdict };
export { AGENT_FILE_BYTES, AGENT_FILES, AI_FILES, classifyAiFile, HEAD_BYTES, LLMS_TXT_PATH, SHOP_FILES, SKILLS_SCHEMA, TDMREP_BYTES, TDMREP_PATH };
