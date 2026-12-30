/**
 * A finding as an issue for a tracker: the target a site sends them to, the Markdown of the issue, and the prefilled
 * "new issue" link. Nothing is sent from the server: the browser opens the link, the person reads it and submits.
 *
 * Pure, so the server that validates the target and the browser that builds the link read the same rules.
 */

/** A repository on GitHub, or a project on a GitLab (gitlab.com or a host of the agency's own). */
export type IssueTarget = { kind: "github"; owner: string; repo: string } | { host: string; kind: "gitlab"; path: string };

/** The longest address the browser is sent to open; past it the body is cut. */
export const MAX_URL_LENGTH = 8000;
const MAX_TITLE = 200;

const GITHUB_OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const GITHUB_REPO = /^[A-Za-z0-9._-]{1,100}$/;
const GITLAB_SEGMENT = /^[A-Za-z0-9._-]{1,100}$/;
const HOSTNAME = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

const dotted = (segment: string): boolean => segment === "." || segment === "..";

const github = (owner: string | undefined, repo: string | undefined): IssueTarget | undefined => {
    const name = repo?.replace(/\.git$/, "");

    return owner !== undefined && name !== undefined && GITHUB_OWNER.test(owner) && GITHUB_REPO.test(name) && !dotted(name) ? { kind: "github", owner, repo: name } : undefined;
};

/**
 * The target a person typed: `owner/repo` or a `https://github.com/owner/repo` address for GitHub, a `https://host/group/project`
 * address for GitLab. Anything else is `undefined`. The result holds only validated parts, and every link is built from them.
 */
export const parseIssueTarget = (input: string): IssueTarget | undefined => {
    const text = input.trim();

    if (text === "" || text.length > 300 || /[\s\\]/.test(text)) {
        return undefined;
    }

    if (!text.includes("://")) {
        const [owner, repo, extra] = text.split("/");

        return extra === undefined ? github(owner, repo) : undefined;
    }

    let url: URL;

    try {
        url = new URL(text);
    } catch {
        return undefined;
    }

    if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "" || !HOSTNAME.test(url.hostname)) {
        return undefined;
    }

    // Only the project's own page, or a page below it (`/-/issues`): the part after `/-/` is not the project's name.
    const segments = url.pathname.split("/").filter((segment) => segment !== "");
    const dash = segments.indexOf("-");
    const path = (dash === -1 ? segments : segments.slice(0, dash)).map((segment, index, all) => (index === all.length - 1 ? segment.replace(/\.git$/, "") : segment));

    if (url.hostname.toLowerCase() === "github.com") {
        return path.length === 2 ? github(path[0], path[1]) : undefined;
    }

    if (path.length < 2 || path.length > 10 || !path.every((segment) => GITLAB_SEGMENT.test(segment) && !dotted(segment))) {
        return undefined;
    }

    return { host: url.hostname.toLowerCase(), kind: "gitlab", path: path.join("/") };
};

/** The target as a person reads it back in the settings field. */
export const showIssueTarget = (target: IssueTarget): string => (target.kind === "github" ? `${target.owner}/${target.repo}` : `https://${target.host}/${target.path}`);

/** A stored value that is not a target this module would have written is not used. */
export const isIssueTarget = (value: unknown): value is IssueTarget => {
    if (typeof value !== "object" || value === null) {
        return false;
    }

    const target = value as Record<string, unknown>;

    return target["kind"] === "github"
        ? typeof target["owner"] === "string" && typeof target["repo"] === "string" && github(target["owner"], target["repo"]) !== undefined
        : target["kind"] === "gitlab" && typeof target["host"] === "string" && typeof target["path"] === "string" && parseIssueTarget(`https://${target["host"]}/${target["path"]}`) !== undefined;
};

/** What a finding says, as the report holds it. */
export interface IssueFinding {
    basis: readonly string[];
    observation: string;
    pages: readonly string[];
    recommendation: string | undefined;
    title: string;
    verify: string | undefined;
}

const LABELS = {
    de: { basis: "Grundlage", full: "Der vollständige Text steht im Bericht:", observation: "Beobachtung", pages: "Seiten", recommendation: "Empfehlung", report: "Bericht", site: "Website", verify: "So prüfst du es" },
    en: { basis: "Basis", full: "The full text is in the report:", observation: "Observation", pages: "Pages", recommendation: "Recommendation", report: "Report", site: "Website", verify: "How to check it" },
} as const;

/**
 * Text that a tracker would turn into a link, a mention or an issue reference. These stay readable but inert: each is put in a
 * code span. (A backslash escape does not stop an autolink or a mention; a code span does.)
 */
const INERT = /(?:https?:\/\/|ftp:\/\/|www\.)[^\s<>]*[^\s<>.,;:!?'")\]]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|@[\w-]+(?:\/[\w-]+)?|[\w.-]+\/[\w.-]+#\d+|#\d+/gi;

/** Markdown's own marks, escaped; the code marks of the report are dropped first, since a stray one would open a code span. */
const MARKS = /[\\*_[\]()<>#|~&!`]/g;

/**
 * Finding text as one safe line of Markdown: no link, no HTML, no mention, no heading, no list, no code block can come out of
 * it, whatever the page it was read from said.
 */
export const plainMarkdown = (text: string): string => {
    const flat = text.replaceAll("`", "").replaceAll(/[\u0000-\u001F\u007F\u2028\u2029]+/g, " ").replaceAll(/\s+/g, " ").trim();
    let out = "";
    let last = 0;

    for (const match of flat.matchAll(INERT)) {
        const at = match.index ?? 0;

        out += flat.slice(last, at).replaceAll(MARKS, "\\$&");
        out += `\`${match[0]}\``;
        last = at + match[0].length;
    }

    return out + flat.slice(last).replaceAll(MARKS, "\\$&");
};

/** A title as plain text on one line. */
export const issueTitle = (title: string): string => {
    const flat = title.replaceAll(/[\u0000-\u001F\u007F\u2028\u2029]+/g, " ").replaceAll(/\s+/g, " ").trim();

    return flat.length > MAX_TITLE ? `${[...flat].slice(0, MAX_TITLE - 1).join("")}…` : flat;
};

/** The pointer at the end of a body, always present: the report has everything this text leaves out. */
const pointer = (locale: "de" | "en", reportUrl: string): string => `${LABELS[locale].full} ${reportUrl}`;

/** The issue's body: the facts of the finding, one block each, then the report link. */
export const issueMarkdown = (finding: IssueFinding, options: { locale: "de" | "en"; reportUrl: string; siteName: string }): string => {
    const label = LABELS[options.locale];
    const lines = [
        `**${label.site}:** ${plainMarkdown(options.siteName)}`,
        ...(finding.pages.length > 0 ? [`**${label.pages}:** ${finding.pages.map((page) => plainMarkdown(page)).join(", ")}`] : []),
        "",
        `**${label.observation}:** ${plainMarkdown(finding.observation)}`,
        ...(finding.recommendation ? ["", `**${label.recommendation}:** ${plainMarkdown(finding.recommendation)}`] : []),
        ...(finding.verify ? ["", `**${label.verify}:** ${plainMarkdown(finding.verify)}`] : []),
        ...(finding.basis.length > 0 ? ["", `**${label.basis}:** ${finding.basis.map((entry) => plainMarkdown(entry)).join("; ")}`] : []),
        "",
        `**${label.report}:** ${options.reportUrl}`,
    ];

    return lines.join("\n");
};

/** The same text for copying: the title on top, as a heading. */
export const issueDocument = (finding: IssueFinding, options: { locale: "de" | "en"; reportUrl: string; siteName: string }): string =>
    `## ${plainMarkdown(finding.title)}\n\n${issueMarkdown(finding, options)}`;

const newIssueUrl = (target: IssueTarget, title: string, body: string): string =>
    target.kind === "github"
        ? `https://github.com/${target.owner}/${target.repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
        : `https://${target.host}/${target.path}/-/issues/new?issue[title]=${encodeURIComponent(title)}&issue[description]=${encodeURIComponent(body)}`;

/**
 * The prefilled "new issue" address. The whole address stays within {@link MAX_URL_LENGTH}: when the body would make it longer,
 * the body is cut before it is encoded and ends with a line saying the full text is in the report.
 */
export const issueUrl = (target: IssueTarget, title: string, body: string, options: { locale: "de" | "en"; reportUrl: string }): string => {
    const heading = issueTitle(title);
    const whole = newIssueUrl(target, heading, body);

    if (whole.length <= MAX_URL_LENGTH) {
        return whole;
    }

    const tail = `\n\n…\n\n${pointer(options.locale, options.reportUrl)}`;
    const points = [...body];
    const build = (keep: number): string => newIssueUrl(target, heading, `${points.slice(0, keep).join("")}${tail}`);
    let low = 0;
    let high = points.length;

    // The longest prefix of the body that still fits, with the pointer line after it. The address only grows with the prefix.
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);

        if (build(middle).length <= MAX_URL_LENGTH) {
            low = middle;
        } else {
            high = middle - 1;
        }
    }

    // The body's only backticks are the code spans of `plainMarkdown`, so an odd number before the cut means it falls inside
    // one. Cut before that span's opening mark instead: the rest of a span would otherwise be live Markdown again.
    const opened = points.slice(0, low).join("").split("`").length % 2 === 0;

    if (opened) {
        low = points.slice(0, low).lastIndexOf("`");
    }

    return build(low);
};
