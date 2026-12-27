/* eslint-disable unicorn/prefer-https -- the tests need plain http addresses */
import { describe, expect, it } from "vitest";

import type { HttpScan } from "@/lib/site-check/http-types";
import { anchorOf } from "@/lib/site-check/report/anchor";
import { ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import mixedContent from "@/lib/site-check/rules/technical/mixed-content";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLACEHOLDER = /\{(\w+)\}/g;

const page = (path: string, body: string, origin = ORIGIN) =>
    pageAt(path, `<html><head><title>T</title></head><body>${body}</body></html>`, { finalUrl: `${origin}${path}`, url: `${origin}${path}` });

describe("technical-mixed-content", () => {
    it("is high for a script over http on an https page", () => {
        const findings = runRules([mixedContent], scan([page("/", '<script src="http://cdn.example.test/app.js"></script>')]));

        expect(findings.map((finding) => [finding.severity, finding.page, finding.values.count, finding.values.blocked])).toStrictEqual([
            ["high", `${ORIGIN}/`, 1, 1],
        ]);
        expect(findings[0]?.values.items).toBe("script http://cdn.example.test/app.js");
    });

    it("is low for an image over http", () => {
        const findings = runRules([mixedContent], scan([page("/", '<img src="http://cdn.example.test/bild.png" alt="">')]));

        expect(findings.map((finding) => [finding.severity, finding.values.blocked])).toStrictEqual([["low", 0]]);
    });

    it("is high for a frame and a stylesheet, low for audio, video and their sources", () => {
        const high = (body: string) => runRules([mixedContent], scan([page("/", body)])).map((finding) => finding.severity);

        expect(high('<iframe src="http://widget.example.test/"></iframe>')).toStrictEqual(["high"]);
        expect(high('<link rel="stylesheet" href="http://cdn.example.test/a.css">')).toStrictEqual(["high"]);
        expect(high('<audio src="http://cdn.example.test/a.mp3"></audio>')).toStrictEqual(["low"]);
        expect(high('<video src="http://cdn.example.test/a.mp4"><source src="http://cdn.example.test/a.webm"></video>')).toStrictEqual(["low"]);
    });

    it("reports one finding for a page with several, at the highest severity, naming the blocked ones first", () => {
        const findings = runRules(
            [mixedContent],
            scan([
                page(
                    "/",
                    '<img src="http://a.test/1.png"><img src="http://a.test/2.png"><script src="HTTP://b.test/x.js"></script><img src="http://a.test/3.png">',
                ),
            ]),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]?.severity).toBe("high");
        expect(findings[0]?.values).toMatchObject({
            blocked: 1,
            count: 4,
            items: "script HTTP://b.test/x.js, img http://a.test/1.png, img http://a.test/2.png …",
        });
    });

    it("does not report https, protocol-relative or relative addresses, a preloaded stylesheet or a link to an http page", () => {
        const findings = runRules(
            [mixedContent],
            scan([
                page(
                    "/",
                    '<script src="https://a.test/x.js"></script><img src="//a.test/i.png"><img src="/i.png"><link rel="preload" href="http://a.test/f.woff2" as="font"><a href="http://a.test/">x</a>',
                ),
            ]),
        );

        expect(findings).toStrictEqual([]);
    });

    it("does not judge a page served over http, where nothing is mixed", () => {
        const findings = runRules([mixedContent], scan([page("/", '<script src="http://a.test/x.js"></script>', "http://example.test")]));

        expect(findings).toStrictEqual([]);
    });

    it("gives a page an anchor that is the rule and the page, whatever it loads", () => {
        const anchor = (body: string): string | undefined => {
            const [finding] = runRules([mixedContent], scan([page("/p", body)]));

            return finding === undefined
                ? undefined
                : anchorOf(
                      finding.ruleId,
                      mixedContent.messages.en.observation.replaceAll(PLACEHOLDER, (_match, name: string) => String(finding.values[name])),
                  );
        };

        expect(anchor('<script src="http://a.test/x.js"></script>')).toBe(`technical-mixed-content|${ORIGIN}/p`);
        expect(anchor('<img src="http://a.test/y.png">')).toBe(`technical-mixed-content|${ORIGIN}/p`);
    });

    it("reads every address of an srcset, on an image and on a source of a picture, and grades them high: browsers do not upgrade them, they block them", () => {
        const findings = runRules(
            [mixedContent],
            scan([
                page(
                    "/",
                    '<img src="https://a.test/ok.png" srcset="https://a.test/1.png 1x, http://a.test/2.png 2x"><picture><source srcset="http://a.test/wide.webp 800w"></picture>',
                ),
            ]),
        );

        expect(findings.map((finding) => [finding.severity, finding.values.count, finding.values.blocked, finding.values.items])).toStrictEqual([
            ["high", 2, 2, "img http://a.test/2.png, source http://a.test/wide.webp"],
        ]);
    });

    it("keeps an image with a plain src low, and a source of a video, which browsers upgrade", () => {
        const severities = (body: string) => runRules([mixedContent], scan([page("/", body)])).map((finding) => finding.severity);

        expect(severities('<img src="http://a.test/1.png">')).toStrictEqual(["low"]);
        expect(severities('<video><source src="http://a.test/1.webm"></video>')).toStrictEqual(["low"]);
        expect(severities('<img src="http://a.test/1.png" srcset="https://a.test/2.png 2x">')).toStrictEqual(["low"]);
    });

    it("is high for an object and an embed, which browsers block", () => {
        const severities = (body: string) => runRules([mixedContent], scan([page("/", body)])).map((finding) => finding.severity);

        expect(severities('<object data="http://a.test/movie.swf"></object>')).toStrictEqual(["high"]);
        expect(severities('<embed src="http://a.test/movie.swf">')).toStrictEqual(["high"]);
        expect(severities('<object data="/local.swf"></object>')).toStrictEqual([]);
    });

    describe("with what the browser saw", () => {
        const withBrowser = (body: string, items: { isBlocked?: boolean; kind: "iframe" | "img" | "script"; url: string }[], at = `${ORIGIN}/`): HttpScan =>
            scan([page("/", body)], { browserMixedContent: { items, page: at } });

        it("reports a script the page added at run time, which the markup does not hold, and marks that the browser alone saw it", () => {
            const findings = runRules([mixedContent], withBrowser("<h1>x</h1>", [{ kind: "script", url: "http://cdn.test/dyn.js" }]));

            expect(findings).toHaveLength(1);
            expect(findings[0]).toMatchObject({
                severity: "high",
                values: { blocked: 1, browser: 1, count: 1, items: "script http://cdn.test/dyn.js (browser)" },
            });
        });

        it("counts an address both sources saw once, and marks only the ones the browser alone saw", () => {
            const findings = runRules(
                [mixedContent],
                withBrowser('<img src="http://cdn.test/a.png">', [
                    { kind: "img", url: "http://cdn.test/a.png" },
                    { kind: "iframe", url: "http://widget.test/f.html" },
                ]),
            );

            expect(findings[0]?.values).toMatchObject({ browser: 1, count: 2, items: "iframe http://widget.test/f.html (browser), img http://cdn.test/a.png" });
            expect(findings[0]?.severity).toBe("high");
        });

        it("grades an image high when the browser blocked it (an srcset image a script added) and low when it upgraded it", () => {
            const severityOf = (isBlocked: boolean) =>
                runRules([mixedContent], withBrowser("<h1>x</h1>", [{ isBlocked, kind: "img", url: "http://cdn.test/a.png" }])).map(
                    (finding) => finding.severity,
                );

            expect(severityOf(true)).toStrictEqual(["high"]);
            expect(severityOf(false)).toStrictEqual(["low"]);
        });

        it("lets the browser's word that an address was blocked count for an address the markup holds as a plain image", () => {
            const findings = runRules(
                [mixedContent],
                withBrowser('<img src="http://cdn.test/a.png">', [{ isBlocked: true, kind: "img", url: "http://cdn.test/a.png" }]),
            );

            expect(findings.map((finding) => [finding.severity, finding.values.count, finding.values.blocked])).toStrictEqual([["high", 1, 1]]);
        });

        it("is low when the browser saw only images, and ignores what it saw on a page that is not judged or not https", () => {
            expect(
                runRules([mixedContent], withBrowser("<h1>x</h1>", [{ kind: "img", url: "http://cdn.test/a.png" }])).map((finding) => finding.severity),
            ).toStrictEqual(["low"]);
            expect(runRules([mixedContent], withBrowser("<h1>x</h1>", [{ kind: "script", url: "http://cdn.test/a.js" }], `${ORIGIN}/other`))).toStrictEqual([]);
        });
    });
});
