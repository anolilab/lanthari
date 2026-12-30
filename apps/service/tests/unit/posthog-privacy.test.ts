import type { CaptureResult } from "posthog-js";
import { describe, expect, it } from "vitest";

import { redactEvent } from "../../src/lib/posthog-privacy";

const event = (properties: Record<string, unknown>, setOnce?: Record<string, unknown>): CaptureResult =>
    ({ $set_once: setOnce, event: "$pageview", properties, uuid: "u" }) as CaptureResult;

describe("redactEvent", () => {
    it("drops an event from a page whose path is a secret", () => {
        expect(redactEvent(event({ $current_url: "https://app.example/shared/abc.def", $pathname: "/shared/abc.def" }))).toBeNull();
        expect(redactEvent(event({ $current_url: "https://app.example/invitation?id=1", $pathname: "/invitation" }))).toBeNull();
    });

    it("cuts query and fragment from the addresses of the others, including the first address of the visit", () => {
        const result = redactEvent(
            event(
                { $current_url: "https://app.example/auth/reset?token=t#x", $pathname: "/auth/reset", $referrer: "https://other.example/a?mail=a@b.c" },
                { $initial_current_url: "https://app.example/?ref=1", $initial_referrer: "$direct" },
            ),
        );

        expect(result?.properties).toMatchObject({ $current_url: "https://app.example/auth/reset", $referrer: "https://other.example/a" });
        expect(result?.$set_once).toMatchObject({ $initial_current_url: "https://app.example/", $initial_referrer: "$direct" });
    });

    it("keeps the token of a shared report out of the previous page of a visit", () => {
        const result = redactEvent(
            event(
                { $current_url: "https://app.example/privacy", $pathname: "/privacy", $prev_pageview_pathname: "/shared/abc.def-token" },
                { $initial_pathname: "/shared/abc.def-token" },
            ),
        );

        expect(result?.properties["$prev_pageview_pathname"]).toBe("/shared/:token");
        expect(result?.$set_once?.["$initial_pathname"]).toBe("/shared/:token");
    });

    it.each(["/sites/new", "/sites/import", "/sites/proofs"])("keeps %s, which is a page and no id", (path) => {
        expect(redactEvent(event({ $pathname: path }))?.properties["$pathname"]).toBe(path);
    });

    it("replaces the ids of a site, a client and a run in the addresses, and keeps the pages that are no id", () => {
        const result = redactEvent(
            event(
                {
                    $current_url: "https://app.example/sites/s_1/runs/r_2?tab=a",
                    $pathname: "/sites/s_1/runs/r_2",
                    $prev_pageview_pathname: "/clients/c_3",
                    $referrer: "https://app.example/sites/new",
                },
                { $initial_pathname: "/client/s_4" },
            ),
        );

        expect(result?.properties).toMatchObject({
            $current_url: "https://app.example/sites/:id/runs/:id",
            $pathname: "/sites/:id/runs/:id",
            $prev_pageview_pathname: "/clients/:id",
            $referrer: "https://app.example/sites/new",
        });
        expect(result?.$set_once?.["$initial_pathname"]).toBe("/client/:id");
    });

    it("cuts the query from an address quoted in an error's text", () => {
        const result = redactEvent(
            event({
                $exception_list: [{ type: "TypeError", value: "Failed to fetch https://app.example/api/x?token=t1 (offline)" }],
                $exception_message: "GET https://app.example/auth/reset?token=t2#f failed",
                $pathname: "/dashboard",
            }),
        );

        expect(result?.properties["$exception_message"]).toBe("GET https://app.example/auth/reset failed");
        expect(result?.properties["$exception_list"]).toStrictEqual([{ type: "TypeError", value: "Failed to fetch https://app.example/api/x (offline)" }]);
    });

    it("treats a path in any case as the router does", () => {
        expect(redactEvent(event({ $current_url: "https://app.example/Shared/abc.def", $pathname: "/Shared/abc.def" }))).toBeNull();
        expect(redactEvent(event({ $pathname: "/INVITATION" }))).toBeNull();

        const result = redactEvent(event({ $pathname: "/dashboard", $prev_pageview_pathname: "/Sites/s_1/Runs/r_2" }));

        expect(result?.properties["$prev_pageview_pathname"]).toBe("/Sites/:id/runs/:id");
    });

    it("cuts the address of a frame's file and the ids of a bare path in an error's text", () => {
        const result = redactEvent(
            event({
                $exception_list: [
                    {
                        stacktrace: { frames: [{ filename: "https://app.example/auth/sign-up?invite=t&email=a@b.c" }, { filename: "https://app.example/assets/app.js" }] },
                        type: "Error",
                        value: "No site at /sites/s_1/runs/r_2",
                    },
                ],
                $pathname: "/dashboard",
            }),
        );

        expect(result?.properties["$exception_list"]).toStrictEqual([
            {
                stacktrace: { frames: [{ filename: "https://app.example/auth/sign-up" }, { filename: "https://app.example/assets/app.js" }] },
                type: "Error",
                value: "No site at /sites/:id/runs/:id",
            },
        ]);
    });

    it("keeps the words of an error's text that follow a path", () => {
        const result = redactEvent(
            event({
                $exception_message: 'GET https://app.example/sites/s_1/runs/r_2 failed with 500 ("/shared/tok.en" and /sites/new stay a page)',
                $pathname: "/dashboard",
            }),
        );

        expect(result?.properties["$exception_message"]).toBe('GET https://app.example/sites/:id/runs/:id failed with 500 ("/shared/:token" and /sites/new stay a page)');
    });

    describe("load times", () => {
        const vitals = (address: string, pathname: string): CaptureResult => ({
            ...event({
                $current_url: address,
                $pathname: pathname,
                $web_vitals_LCP_event: { $current_url: address, id: "v5-1", name: "LCP", value: 1200 },
                $web_vitals_LCP_value: 1200,
            }),
            event: "$web_vitals",
        });

        it("keeps the number and drops the details, which hold the full address", () => {
            expect(redactEvent(vitals("https://app.example/auth/reset?token=t#x", "/auth/reset"))?.properties).toStrictEqual({
                $current_url: "https://app.example/auth/reset",
                $pathname: "/auth/reset",
                $web_vitals_LCP_value: 1200,
            });
        });

        it("files them under the measured page when the visitor has moved on", () => {
            expect(redactEvent(vitals("https://app.example/sites/s_1?tab=a", "/dashboard"))?.properties).toMatchObject({
                $current_url: "https://app.example/sites/:id",
                $pathname: "/sites/:id",
            });
        });

        it("sends nothing about a secret page after the visitor has left it, nor from a secret page about another", () => {
            expect(redactEvent(vitals("https://app.example/shared/abc.def", "/"))).toBeNull();
            expect(redactEvent(vitals("https://app.example/", "/shared/abc.def"))).toBeNull();
        });

        it("sends nothing without a readable address", () => {
            expect(redactEvent(vitals("about", "/"))).toBeNull();
        });
    });

    describe("the data of the link a visit came through", () => {
        it("keeps the app a visitor came from as the referrer", () => {
            expect(redactEvent(event({ $pathname: "/", $referrer: "android-app://com.linkedin.android/" }))?.properties["$referrer"]).toBe("android-app://com.linkedin.android/");
        });

        it("keeps the UTM tags, also as the first link of the visit and of the browser", () => {
            const tags = { utm_campaign: "os-plattform-link", utm_medium: "social", utm_source: "linkedin" };
            const result = redactEvent(event({ ...tags, $pathname: "/", $session_entry_utm_source: "linkedin" }, { $initial_utm_source: "linkedin" }));

            expect(result?.properties).toMatchObject({ ...tags, $session_entry_utm_source: "linkedin" });
            expect(result?.$set_once).toStrictEqual({ $initial_utm_source: "linkedin" });
        });

        it("drops the click ids of ad networks and the words of a search", () => {
            const result = redactEvent(
                event(
                    { $fbc: "fb.1.2.x", $pathname: "/", $session_entry_li_fat_id: "x", fbclid: "x", gclid: "<masked>", li_fat_id: "x", mc_cid: "x", ph_keyword: "x" },
                    { $initial_gclid: "x" },
                ),
            );

            expect(result?.properties).toStrictEqual({ $pathname: "/" });
            expect(result?.$set_once).toStrictEqual({});
        });

        it.each(["a@b.example", "Hallo Welt", "x".repeat(65), null])("drops a UTM tag that is no name: %s", (value) => {
            expect(redactEvent(event({ $pathname: "/", utm_source: value }))?.properties).toStrictEqual({ $pathname: "/" });
        });
    });

    it("lets a null event pass as null", () => {
        expect(redactEvent(null)).toBeNull();
    });

    it("sends nothing from the page of a stored free check and keeps its token out of the next page's referrer, while the check form still sends", () => {
        const token = "AbCdEfGhIjKlMnOpQrStUv.0123abcd"; // gitleaks:allow -- a made-up token shape for the redaction test

        expect(redactEvent(event({ $current_url: `https://app.example/check/${token}`, $pathname: `/check/${token}` }))).toBeNull();
        expect(redactEvent(event({ $current_url: "https://app.example/check?address=beispiel.de", $pathname: "/check" }))?.properties["$pathname"]).toBe("/check");
        expect(redactEvent(event({ $current_url: "https://app.example/checks/datenschutz", $pathname: "/checks/datenschutz" }))).not.toBeNull();

        const next = redactEvent(
            event({ $current_url: "https://app.example/", $pathname: "/", $referrer: `https://app.example/check/${token}`, $prev_pageview_pathname: `/check/${token}` }, { $initial_pathname: `/check/${token}` }),
        );

        expect(next?.properties["$referrer"]).toBe("https://app.example/check/:token");
        expect(next?.properties["$prev_pageview_pathname"]).toBe("/check/:token");
        expect(next?.$set_once?.["$initial_pathname"]).toBe("/check/:token");
    });
});
