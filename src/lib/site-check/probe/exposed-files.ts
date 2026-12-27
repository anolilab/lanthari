import type { NotRunReason, PageResponse, ProbedPath, ProbeKind, SecurityTxtFacts } from "@/lib/site-check/http-types";
import { isChallengeResponse } from "@/lib/site-check/scan/refusal";

/**
 * The fixed list of paths a check of a verified domain asks for, and how an answer to each is judged. Nothing here reads a site's content to
 * choose a path: the list is a constant. An answer is reduced to a verdict at once, and only the verdict (an enum, never a byte of the file)
 * leaves this module. `exposed-files.server.ts` makes the requests.
 *
 * Limits that are accepted: a directory listing is recognised by the title or heading of Apache and nginx (and the servers that word theirs alike), not by the lighttpd, Python
 * `http.server` or IIS styles; and the probe holds to the verified host by name, so a start page that moved to another port of the same host is still probed.
 */

/** The most bytes of an answer that are read: the request asks for this range and the body read stops here. */
const PROBE_BYTES = 200;

interface ProbeFile {
    kind: ProbeKind;
    /** True when the file's first bytes are the file's signature. The bytes are never kept. */
    matches?: (head: Head) => boolean;
    path: string;
}

interface Head {
    bytes: Buffer;
    contentType: string;
    text: string;
}

const startsWithBytes = (bytes: Buffer, expected: ReadonlyArray<number>): boolean => expected.every((value, index) => bytes[index] === value);

const isMarkup = ({ text }: Head): boolean => /^\s*</.test(text);

/** A branch reference, or a commit id (40 hex characters, 64 in a repository that uses SHA-256). */
const GIT_HEAD = /^(?:ref: refs\/|[0-9a-f]{40}(?:[0-9a-f]{24})?\s*$)/;
/** The format number of a working copy (8 to 12) alone, as a current Subversion writes it, or followed by an empty line and the first entry. */
const SVN_ENTRIES = /^(?:8|9|1[0-2])(?:\r?\n(?:\r?\n(?:dir\r?\n)?|$)|$)/;
const ENV_LINE = /^(?:export\s+)?[A-Za-z_][\w.-]*=/;
/** A key written in capitals and at least three characters long: `APP_ENV=`, not `OK=` or `status=`. */
const ENV_STRONG_KEY = /^(?:export\s+)?[A-Z][A-Z0-9_]{2,}=/;
/** The first line of a dump of a database: mysqldump and MariaDB, pg_dump and pg_dumpall, phpMyAdmin, Adminer, the SQLite `.dump`, and a conditional comment such as `/*!40101 SET` or `/*M!999999`. */
const SQL_DUMP_LINE =
    /^(?:-- (?:MySQL dump|MariaDB dump|PostgreSQL database (?:cluster )?dump|phpMyAdmin SQL Dump|Adminer .*dump)|\/\*M?!\d+|PRAGMA foreign_keys=OFF;|BEGIN TRANSACTION;)/;
/** The title or heading of a plain error page of a web server for a refused request. */
const PLAIN_FORBIDDEN = /<(?:title|h1)[^>]*>\s*(?:\d{3}\s+)?(?:Forbidden|Access Denied|Unauthorized|Zugriff verweigert)/i;
const WP_CONFIG = /WordPress|wp-config|DB_(?:NAME|USER|PASSWORD|HOST)/;
/** The magic of a zip file. */
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const;
const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;
/** The magic of a `.DS_Store` file: a 4-byte header, then `Bud1`. */
const DS_STORE_MAGIC = "Bud1";

/** A dump after any empty lines and bare `--` lines (a pg_dump starts with `--` on a line of its own). */
const isSqlDump = ({ text }: Head): boolean => {
    const first = text.split(/\r?\n/).find((line) => line.trim() !== "" && line.trim() !== "--");

    return first !== undefined && SQL_DUMP_LINE.test(first.trimStart());
};

/**
 * Lines of the form KEY=value, in a text that is no markup and is not served as HTML. The first line that is neither empty nor a comment must be one (a page that explains
 * .env files and shows an example further down is not), and the text needs a key written in capitals with at least three characters (`status=ok` and `OK=1` are not)
 * or a second assignment.
 */
const hasEnvLine = (head: Head): boolean => {
    if (isMarkup(head) || /html/i.test(head.contentType)) {
        return false;
    }

    const lines = head.text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "" && !line.startsWith("#"));

    const [first] = lines;

    return (
        first !== undefined &&
        ENV_LINE.test(first) &&
        (lines.some((line) => ENV_STRONG_KEY.test(line)) || lines.filter((line) => ENV_LINE.test(line)).length >= 2)
    );
};

/** An index page that names the folder asked for as its title or heading ("Index of /uploads"), so a page that only happens to say "Index of" does not count. */
const listingOf =
    (path: string) =>
    (head: Head): boolean =>
        new RegExp(`<(?:title|h1)[^>]*>\\s*Index of ${path.replace(/\/$/, "").replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)}/?(?![\\w.-])`, "i").test(
            head.text,
        );

/** The paths of files that must not be reachable, with the signature of each. */
const EXPOSED_FILES: ReadonlyArray<ProbeFile> = [
    { kind: "repository", matches: (head) => !isMarkup(head) && GIT_HEAD.test(head.text.trim()), path: "/.git/HEAD" },
    { kind: "repository", matches: (head) => !isMarkup(head) && !/html/i.test(head.contentType) && SVN_ENTRIES.test(head.text), path: "/.svn/entries" },
    { kind: "config-file", matches: hasEnvLine, path: "/.env" },
    { kind: "config-file", matches: (head) => /^\s*<\?php/i.test(head.text) && WP_CONFIG.test(head.text), path: "/wp-config.php.bak" },
    { kind: "backup-file", matches: (head) => startsWithBytes(head.bytes, ZIP_MAGIC), path: "/backup.zip" },
    { kind: "backup-file", matches: isSqlDump, path: "/dump.sql" },
    {
        kind: "directory-listing",
        matches: (head) => head.bytes.subarray(4, 8).toString("latin1") === DS_STORE_MAGIC && startsWithBytes(head.bytes, [0, 0, 0, 1]),
        path: "/.DS_Store",
    },
    { kind: "directory-listing", matches: listingOf("/uploads/"), path: "/uploads/" },
    { kind: "directory-listing", matches: listingOf("/backup/"), path: "/backup/" },
    { kind: "directory-listing", matches: listingOf("/backups/"), path: "/backups/" },
];

const SECURITY_TXT_PATH = "/.well-known/security.txt";
/** The legacy location (RFC 9116, section 3), asked for only when the first one has no file. A row that could not judge the first names this one too. */
const SECURITY_TXT_LEGACY_PATH = "/security.txt";

/** The security.txt locations, the second asked for only when the first has no file. With `EXPOSED_FILES` at most 12 paths (`exposed-files.test.ts` holds the cap). */
const SECURITY_TXT_FILES: ReadonlyArray<ProbeFile> = [
    { kind: "security-txt", path: SECURITY_TXT_PATH },
    { kind: "security-txt", path: SECURITY_TXT_LEGACY_PATH },
];

const SECURITY_TXT_FIELD = /^(?:Contact|Expires|Policy|Encryption|Acknowledgments|Preferred-Languages|Canonical|Hiring|CSAF):/im;
const PGP_HEADER = /^-----BEGIN PGP SIGNED MESSAGE-----/;

/** The answer of the server as the classifier needs it. The bytes are those of one request, at most `PROBE_BYTES`. */
interface Answer {
    bytes: Buffer;
    headers: Record<string, string>;
    status: number;
    truncated: boolean;
}

interface Verdict {
    facts?: SecurityTxtFacts | undefined;
    outcome: ProbedPath["outcome"];
    reason?: NotRunReason | undefined;
}

/** True when the whole file is in the bytes: not cut by the cap and, for a ranged answer, the range reaches the end. */
const isComplete = ({ bytes, headers, status, truncated }: Answer): boolean => {
    if (truncated) {
        return false;
    }

    if (status !== 206) {
        return true;
    }

    const total = /\/(\d+)\s*$/.exec(headers["content-range"] ?? "")?.[1];

    return total !== undefined && Number(total) <= bytes.length;
};

/** What the first bytes of a security.txt say about its fields. `now` is an instant in milliseconds. */
const securityTxtFacts = (head: Head, isWhole: boolean, now: number): SecurityTxtFacts => {
    const contact = /^Contact:[ \t]*\S/im.test(head.text);
    const expires = /^Expires:[ \t]*(\S+)/im.exec(head.text);
    // A value that runs up to the end of a cut file may be cut itself.
    const isValueCut = expires !== null && !isWhole && expires.index + expires[0].length >= head.text.length;
    const date = expires === null || isValueCut ? Number.NaN : Date.parse(expires[1] ?? "");

    let expiry: SecurityTxtFacts["expires"] = "unknown";

    if (expires === null) {
        expiry = isWhole ? "missing" : "unknown";
    } else if (!Number.isNaN(date)) {
        expiry = date < now ? "passed" : "valid";
    }

    return { contact: contact ? "present" : isWhole ? "missing" : "unknown", expires: expiry };
};

const notTested = (reason: NotRunReason): Verdict => {
    return { outcome: "not-tested", reason };
};

/**
 * What an answer says about a path.
 *
 * A redirect is not followed: for a file that must not be reachable it counts as not reachable, for the security.txt (which may be redirected, RFC 9116 section 3)
 * as not tested. A 401 or 403 for a file that must not be reachable says the server does not hand it to the check: not reachable, unless the answer is a challenge page of a
 * firewall (which says nothing about the file). A 429, a 503 with `Retry-After` and any other server error are not tested, as is a challenge page, for every path; for the
 * security.txt a 401 or 403 is not tested too, since it says nothing about whether the file is there. An answer that is the same page as the site's answer for an address that
 * does not exist (a soft 404) is absent, whatever it holds. `softNotFound` is the first bytes of that page, as bytes, or undefined when the check has none.
 */
const classify = (file: ProbeFile, answer: Answer, now: number, softNotFound?: Buffer): Verdict => {
    const { headers, status } = answer;
    const isSecurityTxt = file.kind === "security-txt";

    if (status >= 300 && status < 400) {
        return isSecurityTxt ? notTested("redirect-not-followed") : { outcome: "absent" };
    }

    if (status === 429 || (status === 503 && headers["retry-after"] !== undefined)) {
        return notTested("rate-limited");
    }

    if (status >= 500) {
        return notTested("error");
    }

    const contentType = headers["content-type"] ?? "";
    // A byte order mark in front of a text file is not part of its first line.
    const bytes = startsWithBytes(answer.bytes, UTF8_BOM) ? answer.bytes.subarray(UTF8_BOM.length) : answer.bytes;
    const head: Head = { bytes, contentType, text: bytes.toString("latin1") };
    const page = { body: head.text, finalUrl: "", headers, status, url: "" } satisfies PageResponse;

    if (isChallengeResponse(page) || headers["cf-mitigated"] === "challenge") {
        return notTested("challenge-page");
    }

    if (status === 401 || status === 403) {
        if (isSecurityTxt) {
            return notTested("access-refused");
        }

        // The server does not hand the file to the check: not reachable. But a firewall's challenge page is markup too, and its title may begin after the bytes read, so
        // an HTML body on a hidden path is a challenge unless it is a plain error page the bytes show (a title or heading that says the access is forbidden or denied).
        return /html/i.test(contentType) && isMarkup(head) && !PLAIN_FORBIDDEN.test(head.text) ? notTested("challenge-page") : { outcome: "absent" };
    }

    if (status !== 200 && status !== 206) {
        return { outcome: "absent" };
    }

    if (softNotFound !== undefined && softNotFound.length > 0 && bytes.equals(softNotFound.subarray(0, PROBE_BYTES))) {
        return { outcome: "absent" };
    }

    if (isSecurityTxt) {
        const isWhole = isComplete(answer);
        // A file cut inside its opening comment has no field in the bytes read: a text file that starts with a comment is taken for what its address says.
        const isFile = !isMarkup(head) && (SECURITY_TXT_FIELD.test(head.text) || PGP_HEADER.test(head.text) || (!isWhole && /^\s*#/.test(head.text)));

        if (!isFile) {
            return { outcome: "absent" };
        }

        // The file is there but served as a web page: RFC 9116 asks for text/plain, so what it says is not taken, and the file is not called missing either.
        return /html/i.test(contentType) ? notTested("served-as-page") : { facts: securityTxtFacts(head, isWhole, now), outcome: "found" };
    }

    return file.matches?.(head) === true ? { outcome: "found" } : { outcome: "absent" };
};

export type { Answer, ProbeFile, Verdict };
export { classify, EXPOSED_FILES, PROBE_BYTES, SECURITY_TXT_FILES, SECURITY_TXT_LEGACY_PATH, SECURITY_TXT_PATH };
