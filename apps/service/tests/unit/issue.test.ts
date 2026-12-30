import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import { isIssueTarget, issueDocument, issueMarkdown, issueTitle, issueUrl, MAX_URL_LENGTH, parseIssueTarget, plainMarkdown, showIssueTarget } from "../../lunora/lib/issue";
import type { IssueFinding, IssueTarget } from "../../lunora/lib/issue";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";

/** A finding as an issue: the target, the link, the length cut and what the text may not turn into. */

const REPORT = "https://app.example/sites/s1/runs/r1#f-abc";
const options = { locale: "de", reportUrl: REPORT, siteName: "Kunde" } as const;
const github: IssueTarget = { kind: "github", owner: "acme", repo: "kunde-site" };
const gitlab: IssueTarget = { host: "git.agentur.example", kind: "gitlab", path: "team/web/kunde" };

const finding = (overrides: Partial<IssueFinding> = {}): IssueFinding => ({
    basis: ["§ 5 DDG https://example.org/ddg"],
    observation: "Es fehlen Header auf `https://kunde.example.de/`.",
    pages: ["https://kunde.example.de/"],
    recommendation: "Header setzen.",
    title: "Sicherheits-Header fehlen",
    verify: "Antwort-Header prüfen.",
    ...overrides,
});

describe("the target", () => {
    it("takes owner/repo and a GitHub address, and a GitLab project address", () => {
        expect(parseIssueTarget("acme/kunde-site")).toEqual(github);
        expect(parseIssueTarget("  acme/kunde-site.git ")).toEqual(github);
        expect(parseIssueTarget("https://github.com/acme/kunde-site")).toEqual(github);
        expect(parseIssueTarget("https://github.com/acme/kunde-site/issues")).toBeUndefined();
        expect(parseIssueTarget("https://git.agentur.example/team/web/kunde")).toEqual(gitlab);
        expect(parseIssueTarget("https://git.agentur.example/team/web/kunde.git")).toEqual(gitlab);
        expect(parseIssueTarget("https://git.agentur.example/team/web/kunde/-/issues")).toEqual(gitlab);
        expect(parseIssueTarget("https://GitLab.com/group/project")).toEqual({ host: "gitlab.com", kind: "gitlab", path: "group/project" });
    });

    it("refuses what is not a repository or a project, and anything that could change where the link goes", () => {
        for (const bad of [
            "",
            "acme",
            "acme/",
            "/kunde",
            "acme/kunde/extra",
            "../kunde",
            "acme/..",
            "ac me/kunde",
            "http://git.agentur.example/team/kunde",
            "javascript:alert(1)",
            "https://user:pw@git.agentur.example/team/kunde",
            "https://git.agentur.example:8443/team/kunde",
            "https://git.agentur.example/team",
            "https://git.agentur.example/team/../kunde",
            "https://git.agentur.example/team/ku nde",
            "https://127.0.0.1/team/kunde",
            "https://localhost/team/kunde",
            "https://evil.example/a\\b/c",
            `https://${"a".repeat(300)}.example/x/y`,
        ]) {
            expect(parseIssueTarget(bad), bad).toBeUndefined();
        }
    });

    it("reads back what it wrote, and refuses a stored value it would not have written", () => {
        for (const target of [github, gitlab]) {
            expect(parseIssueTarget(showIssueTarget(target))).toEqual(target);
            expect(isIssueTarget(target)).toBe(true);
        }

        expect(isIssueTarget({ kind: "github", owner: "a/b", repo: "c" })).toBe(false);
        expect(isIssueTarget({ host: "evil.example/x?", kind: "gitlab", path: "a/b" })).toBe(false);
        expect(isIssueTarget(null)).toBe(false);
    });
});

describe("the link", () => {
    it("builds the GitHub and GitLab new-issue addresses with the title and body encoded", () => {
        const title = "A & B = C #1\n?x";
        const body = "Zeile 1\nZeile 2 & mehr = ü";
        const gh = new URL(issueUrl(github, title, body, options));
        const gl = issueUrl(gitlab, title, body, options);

        expect(gh.origin + gh.pathname).toBe("https://github.com/acme/kunde-site/issues/new");
        expect(gh.searchParams.get("title")).toBe("A & B = C #1 ?x");
        expect(gh.searchParams.get("body")).toBe(body);
        expect(gl.startsWith("https://git.agentur.example/team/web/kunde/-/issues/new?issue[title]=")).toBe(true);

        const parsed = new URL(gl);

        expect(parsed.searchParams.get("issue[title]")).toBe("A & B = C #1 ?x");
        expect(parsed.searchParams.get("issue[description]")).toBe(body);
    });

    it("keeps a short body whole and cuts a long one to fit, with a line that points to the report", () => {
        const short = issueUrl(github, "t", "kurz", options);

        expect(new URL(short).searchParams.get("body")).toBe("kurz");

        const long = "Ä".repeat(20_000);
        const cut = issueUrl(github, "t", long, options);
        const body = new URL(cut).searchParams.get("body") ?? "";

        expect(cut.length).toBeLessThanOrEqual(MAX_URL_LENGTH);
        expect(cut.length).toBeGreaterThan(MAX_URL_LENGTH - 20);
        expect(body.endsWith(`Der vollständige Text steht im Bericht: ${REPORT}`)).toBe(true);
        expect(body.length).toBeLessThan(long.length);
    });

    it("measures the encoded address, so characters that grow in encoding still fit", () => {
        for (const filler of ["a", "ü", "€", "😀", "\n", "&"]) {
            const url = issueUrl(gitlab, "t".repeat(300), filler.repeat(30_000), options);

            expect(url.length, filler).toBeLessThanOrEqual(MAX_URL_LENGTH);
            // A cut never splits a character: the address decodes to text without a lone surrogate.
            expect(new URL(url).searchParams.get("issue[description]") ?? "", filler).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
        }
    });

    it("never cuts inside a code span, so the rest of a span does not turn into live Markdown", () => {
        const tail = "www.a.de/![x](https://evil.example/p.png)";
        const outsideSpans = (markdown: string): string => markdown.replaceAll(/`[^`]*`/g, "").replaceAll(/\\./g, "");
        let cutCount = 0;

        // Move the span across the point where the address runs out, one character at a time.
        for (let padding = 7640; padding < 7780; padding += 1) {
            // Broken into short runs of letters: a long run of one word makes the address matcher in `plainMarkdown` slow. The
            // apostrophe stays one character in the address, so the cut falls where the padding says.
            const text = `${"a'".repeat(Math.floor(padding / 2))}${"a".repeat(padding % 2)}`;
            const body = issueMarkdown(finding({ observation: `${text} ${tail}`, pages: [], basis: [], recommendation: undefined, verify: undefined }), options);
            const cut = new URL(issueUrl(github, "t", body, options)).searchParams.get("body") ?? "";

            if (cut !== body) {
                cutCount += 1;
            }

            // An even number of backticks: every code span that was opened is closed.
            expect(cut.split("`").length % 2, `padding ${padding}`).toBe(1);
            expect(outsideSpans(cut), `padding ${padding}`).not.toContain("](");
        }

        // The range runs from whole bodies into cut ones, so the cut did pass through the span.
        expect(cutCount).toBeGreaterThan(0);
        expect(cutCount).toBeLessThan(140);
    });

    it("caps the title", () => {
        expect([...issueTitle("x".repeat(500))]).toHaveLength(200);
        expect(issueTitle("a\nb\u0000c")).toBe("a b c");
    });
});

/** What is left of Markdown once the code spans and the escaped characters are taken out. */
const bare = (markdown: string): string => markdown.replaceAll(/`[^`]*`/g, "").replaceAll(/\\./g, "");

describe("the Markdown", () => {
    const hostile = [
        "[klick mich](https://evil.example/x)",
        "<img src=x onerror=alert(1)>",
        "<script>alert(1)</script>",
        "# Überschrift\n- Liste\n> Zitat\n```js\ncode\n```",
        "| a | b |\n|---|---|",
        "![bild](https://evil.example/p.png)",
        "mail evil@example.org und @everyone und @team/leads",
        "siehe #123 und acme/other#7",
        "https://evil.example/a?b=c&d=e www.evil.example",
        "**fett** _kursiv_ ~~durch~~ \\ rückwärts",
        "&lt;b&gt; &amp;",
    ];

    it("leaves no link, image, HTML, mention, heading, list or code block in finding text", () => {
        for (const text of hostile) {
            const out = plainMarkdown(text);

            expect(out, text).not.toMatch(/\n/);
            expect(bare(out), text).not.toMatch(/[[\]()<>#|*_~&!`@]/);
            expect(bare(out), text).not.toMatch(/https?:|www\./i);
        }
    });

    it("keeps a URL, an address and a mention readable, inside a code span", () => {
        expect(plainMarkdown("siehe https://kunde.example.de/a?b=1 und @everyone")).toBe("siehe `https://kunde.example.de/a?b=1` und `@everyone`");
        expect(plainMarkdown("Wert `x` hier")).toBe("Wert x hier");
    });

    it("builds the issue with every block, and the document with the title as a heading", () => {
        const text = issueMarkdown(finding(), options);

        expect(text).toContain("**Website:** Kunde");
        expect(text).toContain("**Seiten:** `https://kunde.example.de/`");
        expect(text).toContain("**Beobachtung:** Es fehlen Header auf `https://kunde.example.de/`.");
        expect(text).toContain("**Empfehlung:** Header setzen.");
        expect(text).toContain("**So prüfst du es:** Antwort-Header prüfen.");
        expect(text).toContain("**Grundlage:** § 5 DDG `https://example.org/ddg`");
        expect(text).toContain(`**Bericht:** ${REPORT}`);
        expect(issueDocument(finding(), options).startsWith("## Sicherheits-Header fehlen\n\n**Website:**")).toBe(true);
        expect(issueMarkdown(finding({ pages: [], recommendation: undefined, verify: undefined, basis: [] }), { ...options, locale: "en" })).toContain("**Observation:**");
    });

    it("a hostile finding does not get a link, HTML or a mention into the issue's body", () => {
        const text = issueMarkdown(finding({ observation: hostile.join("\n"), recommendation: hostile[0]!, title: "<b>x</b>" }), options);

        // Only the report link, which the app writes itself, is left as a link.
        const withoutReport = text.replace(`**Bericht:** ${REPORT}`, "");

        expect(bare(withoutReport).replaceAll(/\*\*[A-Za-zäöüß ]+:\*\*/g, "")).not.toMatch(/[[\]()<>#|~&!@]|https?:/);
    });
});

describe("the setting on a site", () => {
    const ORG = "org_1";
    const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
    const member = { ...owner, orgRole: "member", userId: "u2" };
    let current: ReturnType<typeof lunoraTest> | undefined;

    afterEach(() => {
        current?.close();
        current = undefined;
    });

    const siteWith = async () => {
        const t = (current = lunoraTest(schema, { shardKey: ORG }).withIdentity(owner));

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        return { siteId: await t.mutation(sites.create, { address: "kunde.example.de", cadence: "weekly", language: "de" }), t };
    };

    it("stores the validated target, clears it, and refuses what is not one", async () => {
        const { siteId, t } = await siteWith();

        await t.mutation(sites.update, { issueTarget: "https://github.com/acme/kunde-site", siteId });
        expect((await t.query(sites.get, { siteId })).site.issueTarget).toEqual(github);

        await expect(t.mutation(sites.update, { issueTarget: "https://evil.example:99/x", siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        expect((await t.query(sites.get, { siteId })).site.issueTarget).toEqual(github);

        await t.mutation(sites.update, { issueTarget: null, siteId });
        expect((await t.query(sites.get, { siteId })).site.issueTarget).toBeNull();
    });

    it("only owners and admins set it", async () => {
        const { siteId, t } = await siteWith();

        await expect(t.withIdentity(member).mutation(sites.update, { issueTarget: "acme/kunde-site", siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});
