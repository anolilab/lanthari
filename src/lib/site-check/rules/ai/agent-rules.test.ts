import { describe, expect, it } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import type { AiFileFacts, AiFileKind, AiFilesProbe, AiProbedFile, HttpScan } from "@/lib/site-check/http-types";
import agentFileInvalid from "@/lib/site-check/rules/ai/agent-file-invalid";
import agentFileSecret from "@/lib/site-check/rules/ai/agent-file-secret";
import agentFilesDisagree from "@/lib/site-check/rules/ai/agent-files-disagree";
import agentInterfaces from "@/lib/site-check/rules/ai/agent-interfaces";
import skillDigestMismatch from "@/lib/site-check/rules/ai/skill-digest-mismatch";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { formatMessage } from "@/lib/site-check/message";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import aiRules from "@/lib/site-check/rules/ai/registry";
import type { RuleDefinition } from "@/lib/site-check/types";

const file = (kind: AiFileKind, entry: Partial<AiProbedFile> = {}): AiProbedFile => {
    return { kind, outcome: "absent", path: `${ORIGIN}/.well-known/${kind}`, ...entry };
};

const probe = (entries: AiProbedFile[] = [], isShop = false): AiFilesProbe => {
    return { entries, ...(isShop && { isShop: true as const }), origin: ORIGIN };
};

const verified = (aiFiles: AiFilesProbe, html = goodHtml()): HttpScan =>
    scan([pageAt("/", html)], { aiFiles, browserText: { page: `${ORIGIN}/`, textLength: 100 } });
const run = (rule: RuleDefinition<HttpScan>, input: HttpScan, context = areaContext()) => runRules([rule], input, context);

const found = (kind: AiFileKind, facts?: AiFileFacts, path?: string): AiProbedFile =>
    file(kind, { ...(facts !== undefined && { facts }), outcome: "found", ...(path !== undefined && { path }) });

describe("the rules about the files for agents", () => {
    const rules = [agentFileInvalid, agentFileSecret, agentFilesDisagree, agentInterfaces, skillDigestMismatch];

    it("have texts in both languages whose placeholders are filled, and belong to the group ai", () => {
        const samples: Record<string, Record<string, number | string>[]> = {
            "ai-agent-file-invalid": [
                { field: "", member: 0, name: "/.well-known/agent-card.json", url: `${ORIGIN}/.well-known/agent-card.json` },
                { field: "issuer", member: 1, name: "/.well-known/oauth-authorization-server", url: `${ORIGIN}/.well-known/oauth-authorization-server` },
            ],
            "ai-agent-file-secret": [{ kind: "GitHub token", url: `${ORIGIN}/.well-known/ucp` }],
            "ai-agent-files-disagree": [
                { member: "issuer", name: "/.well-known/oauth-authorization-server", origin: ORIGIN, url: `${ORIGIN}/.well-known/oauth-authorization-server` },
            ],
            "ai-agent-interfaces": [
                { none: 1, files: "", moved: 0, redirects: "" },
                { none: 0, files: " /.well-known/ucp.", moved: 1, redirects: " /.well-known/acp.json." },
            ],
            "ai-skill-digest-mismatch": [{ url: `${ORIGIN}/.well-known/agent-skills/a/SKILL.md` }],
        };

        for (const rule of rules) {
            expect(rule.group).toBe("ai");
            expect(catalogProblems(rule, samples[rule.id] ?? []), rule.id).toStrictEqual([]);
        }
    });

    it("are silent in a scan the probe did not run for (the free check) and in one whose probe did not run at all", () => {
        for (const rule of rules) {
            expect(run(rule, scan([pageAt("/", goodHtml())])), rule.id).toStrictEqual([]);
            expect(run(rule, verified({ reason: "deadline" })), rule.id).toStrictEqual([]);
        }
    });

    it("have the severities of the plan: information, low, low, low and medium", () => {
        expect(rules.map((rule) => [rule.id, rule.severity, rule.kind]).sort()).toStrictEqual([
            ["ai-agent-file-invalid", "low", "measured"],
            ["ai-agent-file-secret", "medium", "measured"],
            ["ai-agent-files-disagree", "low", "measured"],
            ["ai-agent-interfaces", "ok", "measured"],
            ["ai-skill-digest-mismatch", "low", "measured"],
        ]);
    });

    it("never quote what a file holds: every value of a finding is a fixed label, a count or an address the check formed", () => {
        const secret = `ghp_${"Q7wXk2MnB4tR9pLcV3dE5fG7hJ9kL1mN3pQ5"}`;
        const input = verified(
            probe(
                [
                    found("oauth-server", { mismatch: "issuer" }),
                    found("agent-card", { field: "description", invalid: "member" }),
                    found("ucp", { secret: "github-token" }),
                ],
                true,
            ),
        );
        const text = JSON.stringify([agentFileInvalid, agentFilesDisagree, agentFileSecret].flatMap((rule) => run(rule, input)));

        expect(text).not.toContain(secret);
        expect(text).not.toContain("ghp_");
    });
});

describe("ai-agent-interfaces", () => {
    it("says none found and nothing to do for an ordinary site, in one row that is information", () => {
        const results = run(agentInterfaces, verified(probe()));
        const row = results.find((result) => result.state === "ok");

        expect(row).toMatchObject({ severity: "ok", state: "ok", values: { none: 1, files: "", moved: 0 } });
        expect(
            formatMessage(agentInterfaces.messages.de.observation, row?.values ?? {})
                .map((segment) => segment.value)
                .join(""),
        ).toContain("nichts zu tun");
        expect(
            formatMessage(agentInterfaces.messages.en.observation, row?.values ?? {})
                .map((segment) => segment.value)
                .join(""),
        ).toContain("nothing to do");
        // One row, not one per standard, and the one other row says that a shop file was not asked for.
        expect(results.map((result) => result.state).sort()).toStrictEqual(["not-applicable", "ok"]);
        expect(results.find((result) => result.state === "not-applicable")).toMatchObject({ values: { reason: "shop-files-not-asked" } });
    });

    it("names what was found, in one row, whether the file is valid or not, and WebMCP forms of the start page", () => {
        const html = goodHtml("", '<h1>x</h1><form toolname="search" tooldescription="Sucht"><input name="q"></form><form><input name="p"></form>');
        const results = run(
            agentInterfaces,
            verified(probe([found("api-catalog"), found("agent-card", { field: "name", invalid: "member" }), file("oauth-server")], true), html),
        );

        expect(results).toHaveLength(1);
        expect(results[0]?.values["files"]).toBe(" /.well-known/api-catalog, /.well-known/agent-card.json, WebMCP (toolname).");
        expect(results[0]?.values["none"]).toBe(0);
    });

    it("reads a markup that merely names toolname as no tool, and counts a form with a toolname", () => {
        const result = (html: string) => run(agentInterfaces, verified(probe([], true), html)).find((entry) => entry.state === "ok");

        expect(result(goodHtml("", '<p>toolname="x"</p><form tooldescription="y"></form><form toolname=""></form>'))?.values["none"]).toBe(1);
        expect(result(goodHtml("", '<form toolname="x"></form>'))?.values["none"]).toBe(0);
    });

    it("notes a redirect and does not count the address as a file", () => {
        const row = run(agentInterfaces, verified(probe([file("api-catalog", { facts: { redirect: true } })], true))).find((result) => result.state === "ok");

        expect(row?.values).toMatchObject({ none: 1, moved: 1, redirects: " /.well-known/api-catalog." });
    });

    it("asks no shop file of a site that is no shop, and says so in a row that is no gap; a shop gets no such row", () => {
        const plain = run(agentInterfaces, verified(probe()));
        const shop = run(agentInterfaces, verified(probe([], true)));

        expect(plain.some((result) => result.state === "not-applicable" && result.values["reason"] === "shop-files-not-asked")).toBe(true);
        expect(shop.some((result) => result.state === "not-applicable")).toBe(false);
    });

    it("says not tested, once for each reason with its addresses, when requests could not be judged, and does not say none found then", () => {
        const input = verified(
            probe(
                [
                    file("api-catalog", { outcome: "not-tested", reason: "rate-limited" }),
                    file("agent-card", { outcome: "not-tested", reason: "rate-limited" }),
                    file("ucp", { outcome: "not-tested", reason: "access-refused" }),
                ],
                true,
            ),
        );
        const results = run(agentInterfaces, input);

        expect(results.filter((result) => result.state === "ok")).toStrictEqual([]);
        expect(results.map((result) => [result.values["reason"], result.values["count"]])).toStrictEqual([
            ["rate-limited", 2],
            ["access-refused", 1],
        ]);
        expect(results[0]?.values["addresses"]).toBe(`${ORIGIN}/.well-known/api-catalog\n${ORIGIN}/.well-known/agent-card`);
    });

    it("still names what was found when another request could not be judged", () => {
        const results = run(agentInterfaces, verified(probe([found("ucp"), file("acp", { outcome: "not-tested", reason: "error" })], true)));

        expect(results.map((result) => result.state)).toStrictEqual(["ok", "not-tested"]);
    });

    it("does not count the not tested row of a skill file as a file, and does not say none found then", () => {
        const results = run(agentInterfaces, verified(probe([file("skill-file", { outcome: "not-tested", reason: "truncated" })], true)));

        expect(results.map((result) => result.state)).toStrictEqual(["not-tested"]);
    });
});

describe("ai-agent-file-invalid", () => {
    it("is low, one finding for each file that is wrong, and names the file and the member or the parse failure", () => {
        const input = verified(
            probe(
                [
                    found("agent-card", { invalid: "not-json" }),
                    found("oauth-resource", { field: "resource", invalid: "member" }),
                    found("api-catalog"),
                    file("ucp"),
                ],
                true,
            ),
        );
        const results = run(agentFileInvalid, input);

        expect(results.map((result) => result.state)).toStrictEqual(["found", "found"]);
        expect(results.map((result) => ({ field: result.values["field"], member: result.values["member"], url: result.values["url"] }))).toStrictEqual([
            { field: "", member: 0, url: `${ORIGIN}/.well-known/agent-card` },
            { field: "resource", member: 1, url: `${ORIGIN}/.well-known/oauth-resource` },
        ]);
        expect(
            formatMessage(agentFileInvalid.messages.de.observation, results[1]?.values ?? {})
                .map((segment) => segment.value)
                .join(""),
        ).toContain("Das Feld „resource“ fehlt");
        expect(
            formatMessage(agentFileInvalid.messages.de.observation, results[0]?.values ?? {})
                .map((segment) => segment.value)
                .join(""),
        ).toContain("nicht als JSON lesen");
    });

    it("has one code span, the address, so the finding keeps its name when the member changes", () => {
        const [result] = run(agentFileInvalid, verified(probe([found("oauth-server", { field: "issuer", invalid: "member" })])));
        const spans = formatMessage(agentFileInvalid.messages.en.observation, result?.values ?? {}).filter((segment) => segment.kind === "code");

        expect(spans.map((segment) => segment.value)).toStrictEqual([`${ORIGIN}/.well-known/oauth-server`]);
    });

    it("finds nothing for an absent file, a valid one, or a request not judged", () => {
        expect(
            run(agentFileInvalid, verified(probe([file("agent-card"), found("ucp"), file("acp", { outcome: "not-tested", reason: "error" })], true))),
        ).toStrictEqual([]);
    });

    it("is judged the same in every legal area", () => {
        for (const area of ["de", "at", "ch"] as const) {
            expect(run(agentFileInvalid, verified(probe([found("agent-card", { invalid: "not-json" })])), areaContext({ area })), area).toHaveLength(1);
        }
    });
});

describe("ai-agent-files-disagree", () => {
    it("is low for an issuer or a resource that does not match the address, one finding for each file", () => {
        const input = verified(
            probe([found("oauth-server", { mismatch: "issuer" }), found("oauth-resource", { mismatch: "resource" }), found("oauth-server")]),
        );
        const results = run(agentFilesDisagree, input);

        expect(results.map((result) => result.values["member"])).toStrictEqual(["issuer", "resource"]);
        expect(agentFilesDisagree.basis.map((entry) => entry.url)).toStrictEqual([
            "https://www.rfc-editor.org/rfc/rfc8414",
            "https://www.rfc-editor.org/rfc/rfc9728",
        ]);
        expect(agentFilesDisagree.basis.every((entry) => /RFC \d+, (?:Abschnitte|sections) .*3\.3/.test(`${entry.reference} ${entry.referenceEn ?? ""}`))).toBe(
            true,
        );
    });

    it("says nothing when the files agree or a file is absent", () => {
        expect(run(agentFilesDisagree, verified(probe([found("oauth-server"), file("oauth-resource")])))).toStrictEqual([]);
    });
});

describe("ai-skill-digest-mismatch", () => {
    it("is low for a skill file whose hash differs from its index, one finding for each", () => {
        const results = run(
            skillDigestMismatch,
            verified(
                probe([
                    found("skill-file", { digest: "mismatch" }, `${ORIGIN}/a.md`),
                    found("skill-file", undefined, `${ORIGIN}/b.md`),
                    file("skill-file", { path: `${ORIGIN}/c.md` }),
                ]),
            ),
        );

        expect(results.map((result) => result.values["url"])).toStrictEqual([`${ORIGIN}/a.md`]);
    });
});

describe("ai-agent-file-secret", () => {
    it("is medium and names the address and the kind, and nothing of the value", () => {
        const [result] = run(agentFileSecret, verified(probe([found("agent-card", { secret: "stripe-key" }), found("api-catalog")])));

        expect(result).toMatchObject({ state: "found", values: { kind: "Stripe live key", url: `${ORIGIN}/.well-known/agent-card` } });
        expect(agentFileSecret.severity).toBe("medium");
    });

    it("also looks at the files of the first version, and not at the answer to the request for Markdown", () => {
        const results = run(agentFileSecret, verified(probe([found("llms-txt", { secret: "github-token" }, `${ORIGIN}/llms.txt`)])));

        expect(results.map((result) => result.values["url"])).toStrictEqual([`${ORIGIN}/llms.txt`]);
    });
});

describe("the report of a check with the files for agents", () => {
    it("shows the one information row in the group ai and a finding in the group, and no value of any file", () => {
        const input = verified(probe([found("agent-card", { field: "name", invalid: "member" }), found("ucp", { secret: "github-token" })], true));
        const findings = [...run(agentInterfaces, input), ...run(agentFileInvalid, input), ...run(agentFileSecret, input)];
        const model = buildReport(findings, { locale: "de", pagesChecked: 1, rules: aiRules, scannedOn: "2026-12-23", site: ORIGIN });
        const text = JSON.stringify(toJsonReport(model));

        expect(model.fine.map((row) => row.ruleId)).toStrictEqual(["ai-agent-interfaces"]);
        expect(model.groups.map((entry) => entry.group)).toStrictEqual(["ai"]);
        expect(model.notTested.some((row) => row.ruleId === "ai-agent-interfaces" && row.state === "not-applicable")).toBe(false);

        expect(text).toContain("ai-agent-interfaces");
        expect(text).toContain("ai-agent-file-invalid");
        expect(text).toContain("ai-agent-file-secret");
        expect(text).not.toContain("ghp_");
    });
});
