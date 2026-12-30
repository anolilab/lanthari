import { describe, expect, it } from "vitest";

import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { consentStatesOf, servicesOf } from "@/lib/site-check/report/services";
import httpRules from "@/lib/site-check/rules/registry";

describe("servicesOf", () => {
    it("says nothing was measured when the browser step left no hosts", () => {
        expect(servicesOf(undefined, ["frame.example.test"])).toStrictEqual({ framed: [], known: [], measured: false, unknown: [] });
    });

    it("says it was measured and nothing was called when the list is empty", () => {
        expect(servicesOf([])).toStrictEqual({ framed: [], known: [], measured: true, unknown: [] });
    });

    it("groups the hosts of one service, sorted, and lists a host the registry does not know apart", () => {
        const overview = servicesOf([
            "www.youtube-nocookie.com",
            "fonts.gstatic.com",
            "zz.unknown.example.test",
            "fonts.googleapis.com",
            "www.youtube.com",
            "aa.unknown.example.test",
        ]);

        expect(overview.measured).toBe(true);
        expect(overview.known.map((service) => service.name)).toStrictEqual(["Google Fonts", "YouTube"]);
        expect(overview.known[0]?.hosts).toStrictEqual(["fonts.googleapis.com", "fonts.gstatic.com"]);
        expect(overview.known[1]?.hosts).toStrictEqual(["www.youtube-nocookie.com", "www.youtube.com"]);
        expect(overview.known[1]?.role).toBe("video");
        expect(overview.unknown).toStrictEqual(["aa.unknown.example.test", "zz.unknown.example.test"]);
        expect(overview).not.toHaveProperty("moreUnknown");
    });

    it("lists each host once and caps the unknown ones, counting what was left out", () => {
        const hosts = Array.from({ length: 55 }, (_, index) => `h${String(index).padStart(2, "0")}.unknown.example.test`);
        const overview = servicesOf([...hosts, ...hosts]);

        expect(overview.unknown).toHaveLength(40);
        expect(overview.moreUnknown).toBe(15);
    });

    it("lists the frames the page asked for apart, so a page with only an embed is not read as calling no one", () => {
        const overview = servicesOf([], ["www.youtube-nocookie.com", "frame.example.test", "www.youtube-nocookie.com"]);

        expect(overview.framed).toStrictEqual(["frame.example.test", "www.youtube-nocookie.com"]);
        expect(overview.known).toStrictEqual([]);
    });

    it("caps the hosts of one service", () => {
        const hosts = Array.from({ length: 30 }, (_, index) => `n${String(index).padStart(2, "0")}.google-analytics.com`);

        expect(servicesOf(hosts).known[0]?.hosts).toHaveLength(20);
    });

    it("never names a service for a host that only looks like a vendor's", () => {
        expect(servicesOf(["evil-fonts.googleapis.com.example.test"]).known).toStrictEqual([]);
    });
});

describe("consentStatesOf", () => {
    it("shows before and after for each captured state and marks a missing side as not measured", () => {
        const states = consentStatesOf([
            { after: ["www.youtube-nocookie.com"], before: ["fonts.googleapis.com"], state: "reject" },
            { before: ["fonts.googleapis.com"], state: "none" },
        ]);

        expect(states).toHaveLength(2);
        expect(states[0]).toMatchObject({ state: "reject" });
        expect(states[0]?.before.measured).toBe(true);
        expect(states[0]?.before.known[0]?.name).toBe("Google Fonts");
        expect(states[0]?.after.known[0]?.name).toBe("YouTube");
        expect(states[1]?.before.measured).toBe(true);
        expect(states[1]?.after.measured).toBe(false);
    });

    it("marks an empty captured list as measured, not as missing", () => {
        const [state] = consentStatesOf([{ after: [], before: [], state: "accept" }]);

        expect(state?.before).toStrictEqual({ framed: [], known: [], measured: true, unknown: [] });
        expect(state?.after).toStrictEqual({ framed: [], known: [], measured: true, unknown: [] });
    });
});

describe("the report carries the overview", () => {
    const options = { locale: "de" as const, rules: httpRules, scannedOn: "2026-12-11", site: "example.test" };

    it("adds it to the JSON report only when there is one", () => {
        const services = servicesOf(["js.stripe.com"]);

        expect(toJsonReport(buildReport([], { ...options, services })).services).toStrictEqual(services);
        expect(toJsonReport(buildReport([], options))).not.toHaveProperty("services");
    });

    it("adds the consent states only when they were captured", () => {
        const consentStates = consentStatesOf([{ after: ["google-analytics.com"], before: ["fonts.googleapis.com"], state: "none" }]);

        expect(toJsonReport(buildReport([], { ...options, consentStates })).consentStates).toStrictEqual(consentStates);
        expect(toJsonReport(buildReport([], options))).not.toHaveProperty("consentStates");
    });
});
