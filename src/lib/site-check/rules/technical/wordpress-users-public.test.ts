import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, HTML_HEADERS, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import wordpressUsersPublic from "@/lib/site-check/rules/technical/wordpress-users-public";
import { runRules } from "@/lib/site-check/rules/run-rules";

const wordpress = pageAt("/", goodHtml('<link rel="stylesheet" href="/wp-content/themes/x/style.css">'));
const users = (body: string, status = 200) =>
    page(body, {
        finalUrl: `${ORIGIN}/wp-json/wp/v2/users`,
        headers: { ...HTML_HEADERS, "content-type": "application/json" },
        role: "wordpress-users",
        status,
        url: `${ORIGIN}/wp-json/wp/v2/users`,
    });

describe("technical-wordpress-users-public", () => {
    it("reports a public user list and returns only the number of accounts", () => {
        const findings = runRules(
            [wordpressUsersPublic],
            scan([wordpress, users('[{"id":1,"name":"Erika Muster","slug":"erika"},{"id":2,"name":"Max","slug":"max"}]')]),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            kind: "measured",
            ruleId: "technical-wordpress-users-public",
            state: "found",
            values: { count: 2, url: `${ORIGIN}/wp-json/wp/v2/users` },
        });
        expect(JSON.stringify(findings[0]?.values)).not.toContain("erika");
    });

    it("stays silent for a locked list, an empty list and an error answer", () => {
        expect(runRules([wordpressUsersPublic], scan([wordpress, users('{"code":"rest_cannot_access"}', 401)]))).toStrictEqual([]);
        expect(runRules([wordpressUsersPublic], scan([wordpress, users("[]")]))).toStrictEqual([]);
        expect(runRules([wordpressUsersPublic], scan([wordpress, users("<html>nicht json</html>")]))).toStrictEqual([]);
    });

    it("reports not applicable when the site is not WordPress and not tested when the probe did not finish", () => {
        expect(runRules([wordpressUsersPublic], scan([pageAt("/", goodHtml())])).map((finding) => finding.state)).toStrictEqual(["not-applicable"]);
        expect(
            runRules(
                [wordpressUsersPublic],
                scan([wordpress], { incomplete: [{ reason: "deadline", role: "wordpress-users", url: `${ORIGIN}/wp-json/wp/v2/users` }] }),
            ).map((finding) => finding.state),
        ).toStrictEqual(["not-tested"]);
    });

    it("reports not tested, never not applicable, when the start page did not load", () => {
        const findings = runRules([wordpressUsersPublic], scan([], { incomplete: [{ reason: "deadline", role: "start", url: `${ORIGIN}/` }] }));

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(wordpressUsersPublic, [{ count: 2, url: `${ORIGIN}/wp-json/wp/v2/users` }])).toStrictEqual([]);
    });
});
