import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { parseAddress } from "@/lib/site-check/rules/technical/libraries";
import outdatedLibrary from "@/lib/site-check/rules/technical/outdated-library";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

const script = (src: string): string => `<script src="${src}"></script>`;
const sheet = (href: string): string => `<link rel="stylesheet" href="${href}">`;

describe("parseAddress", () => {
    it("reads the version from common CDN and file-name patterns", () => {
        expect(parseAddress("https://example.test/js/jquery-1.12.4.min.js", ORIGIN)).toStrictEqual({ library: "jQuery", version: "1.12.4" });
        expect(parseAddress("https://cdn.example.test/ajax/libs/jquery/3.4.1/jquery.min.js", ORIGIN)).toStrictEqual({ library: "jQuery", version: "3.4.1" });
        expect(parseAddress("https://example.test/js/jquery.min.js?ver=3.3.7", ORIGIN)).toStrictEqual({ library: "jQuery", version: "3.3.7" });
        expect(parseAddress("https://example.test/js/bootstrap-4.3.0.min.js", ORIGIN)).toStrictEqual({ library: "Bootstrap", version: "4.3.0" });
        expect(parseAddress("https://example.test/css/bootstrap.min.css?ver=3.3.7", ORIGIN)).toStrictEqual({ library: "Bootstrap", version: "3.3.7" });
        expect(parseAddress("https://example.test/js/angular-1.8.2.min.js", ORIGIN)).toStrictEqual({ library: "AngularJS", version: "1.8.2" });
        expect(parseAddress("https://cdnjs.cloudflare.com/ajax/libs/angular.js/1.8.2/angular.min.js", ORIGIN)).toStrictEqual({
            library: "AngularJS",
            version: "1.8.2",
        });
        expect(parseAddress("https://ajax.googleapis.com/ajax/libs/angularjs/1.8.2/angular.min.js", ORIGIN)).toStrictEqual({
            library: "AngularJS",
            version: "1.8.2",
        });
    });

    it("stays silent for current versions, other packages and unversioned addresses", () => {
        expect(parseAddress("https://example.test/js/jquery-3.7.1.min.js", ORIGIN)).toBeUndefined();
        expect(parseAddress("https://example.test/js/jquery-3.5.0.min.js", ORIGIN)).toBeUndefined();
        expect(parseAddress("https://example.test/js/bootstrap-4.3.1.min.js", ORIGIN)).toBeUndefined();
        expect(parseAddress("https://example.test/js/bootstrap-5.3.3.min.js", ORIGIN)).toBeUndefined();
        expect(parseAddress("https://example.test/js/angular-2.4.3.min.js", ORIGIN)).toBeUndefined();
        expect(parseAddress("https://example.test/js/jquery-ui-1.13.2.min.js", ORIGIN)).toBeUndefined();
        expect(parseAddress("https://example.test/js/jquery.migrate.min.js", ORIGIN)).toBeUndefined();
        expect(parseAddress("https://example.test/js/bootstrap-icons.js", ORIGIN)).toBeUndefined();
        expect(parseAddress("https://example.test/js/app.js", ORIGIN)).toBeUndefined();
        expect(parseAddress("https://example.test/js/app%2.js", ORIGIN)).toBeUndefined();
    });
});

const named = (findings: ReturnType<typeof runRules>): string[] => findings.map(({ values }) => `${String(values.library)} ${String(values.version)}`).sort();

const statedOnly = (library: string, version: string): ReturnType<typeof runRules> =>
    runRules([outdatedLibrary], scan([pageAt("/", goodHtml(""))], { browserLibraries: { items: [{ library, version }], page: `${ORIGIN}/` } }));

describe("technical-outdated-library", () => {
    it("reports each outdated library and version once per page", () => {
        const html = goodHtml(script("/js/jquery-1.12.4.min.js") + script("/js/jquery-1.12.4.min.js") + sheet("/css/bootstrap-4.3.0.min.css"));

        const findings = runRules([outdatedLibrary], scan([pageAt("/", html)]));

        expect(named(findings)).toStrictEqual(["Bootstrap 4.3.0", "jQuery 1.12.4"]);
        expect(findings[0]).toMatchObject({ group: "technical", kind: "measured", page: `${ORIGIN}/`, ruleId: "technical-outdated-library", state: "found" });
    });

    it("stays silent for current versions and for images with similar names", () => {
        const html = goodHtml(script("/js/jquery-3.7.1.min.js") + sheet("/css/bootstrap-5.3.3.min.css") + `<img src="/img/jquery-1.0.0.png" alt="">`);

        expect(runRules([outdatedLibrary], scan([pageAt("/", html)]))).toStrictEqual([]);
    });

    it("finds an outdated library after more than 50 images or other subresources", () => {
        const images = Array.from({ length: 60 }, (_, index) => `<img src="/img/${String(index)}.png" alt="">`).join("");
        const html = goodHtml(images + script("/js/jquery-1.12.4.min.js"));
        const findings = runRules([outdatedLibrary], scan([pageAt("/", html)]));

        expect(named(findings)).toStrictEqual(["jQuery 1.12.4"]);
    });

    it("does not throw on a malformed percent escape in a script address", () => {
        const html = goodHtml(script("/js/app%2.js"));

        expect(runRules([outdatedLibrary], scan([pageAt("/", html)]))).toStrictEqual([]);
    });

    it("reports a bundled library by the version the running page states", () => {
        const browserLibraries = { items: [{ library: "jQuery", version: "1.12.4" }], page: `${ORIGIN}/` };
        const findings = runRules([outdatedLibrary], scan([pageAt("/", goodHtml(script("/assets/app.js")))], { browserLibraries }));

        expect(named(findings)).toStrictEqual(["jQuery 1.12.4"]);
    });

    it("believes the page over a version in the query of an address", () => {
        const html = goodHtml(script("/js/jquery.min.js?ver=3.3.7"));
        const stated = (version: string) => {
            return { browserLibraries: { items: [{ library: "jQuery", version }], page: `${ORIGIN}/` } };
        };

        expect(runRules([outdatedLibrary], scan([pageAt("/", html)], stated("3.7.1")))).toStrictEqual([]);
        expect(named(runRules([outdatedLibrary], scan([pageAt("/", html)], stated("3.4.1"))))).toStrictEqual(["jQuery 3.4.1"]);
    });

    it("names one copy once when the address shortens its version, and a second copy as well", () => {
        const html = goodHtml(script("/js/jquery-3.4.js") + script("/js/jquery-1.12.4.min.js"));
        const browserLibraries = { items: [{ library: "jQuery", version: "3.4.1" }], page: `${ORIGIN}/` };
        const findings = runRules([outdatedLibrary], scan([pageAt("/", html)], { browserLibraries }));

        expect(named(findings)).toStrictEqual(["jQuery 1.12.4", "jQuery 3.4.1"]);
    });

    it("names the published vulnerabilities of the version and the version that fixes them", () => {
        const [finding] = statedOnly("jQuery", "3.4.1");

        expect(finding?.values.advisoriesEn).toContain(
            "2 vulnerabilities are published for this version: CVE-2020-11023, CVE-2020-11022. Version 3.5.0 fixes them.",
        );
        expect(finding?.values.advisoriesDe).toContain(
            "Zu dieser Version sind 2 Sicherheitslücken veröffentlicht: CVE-2020-11023, CVE-2020-11022. Behoben sind sie in Version 3.5.0.",
        );
    });

    it("names one alone, three of many, and says when there is no fixed version", () => {
        expect(statedOnly("Knockout", "3.4.2")[0]?.values.advisoriesEn).toContain(
            "One vulnerability is published for this version: CVE-2019-14862. Version 3.5.0 fixes it.",
        );
        expect(statedOnly("jQuery", "1.8.0")[0]?.values.advisoriesEn).toMatch(
            / \d+ vulnerabilities are published for this version, among them CVE-[\d-]+, CVE-[\d-]+, CVE-[\d-]+\. /,
        );
        expect(statedOnly("Bootstrap", "3.4.1")[0]?.values.advisoriesEn).toContain("The database names no version without a published vulnerability.");
    });

    it("covers a library that no address is read for, and stays silent for its fixed version", () => {
        expect(named(statedOnly("jQuery UI", "1.12.1"))).toStrictEqual(["jQuery UI 1.12.1"]);
        expect(statedOnly("jQuery UI", "1.14.1")).toStrictEqual([]);
        expect(statedOnly("jQuery", "3.7.1")).toStrictEqual([]);
    });

    it("gives each library of a page a name of its own, so one can be settled without the other", () => {
        expect(outdatedLibrary.messages.de.observation).toContain("`{library}`");
        expect(outdatedLibrary.messages.en.observation).toContain("`{library}`");
    });

    it("leaves out what the browser read on another page", () => {
        const browserLibraries = { items: [{ library: "jQuery", version: "1.12.4" }], page: `${ORIGIN}/other` };

        expect(runRules([outdatedLibrary], scan([pageAt("/", goodHtml(""))], { browserLibraries }))).toStrictEqual([]);
    });

    it("reports not tested when the start page did not load or was cut off", () => {
        expect(
            runRules([outdatedLibrary], scan([], { incomplete: [{ reason: "timeout", role: "start", url: `${ORIGIN}/` }] })).map((finding) => finding.state),
        ).toStrictEqual(["not-tested"]);
        expect(runRules([outdatedLibrary], scan([pageAt("/", "<p>x</p>", { truncated: true })])).map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(
            catalogProblems(outdatedLibrary, [{ advisoriesDe: "", advisoriesEn: "", library: "jQuery", url: `${ORIGIN}/`, version: "1.12.4" }]),
        ).toStrictEqual([]);
    });
});
