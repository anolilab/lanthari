import { describe, expect, it } from "vitest";

import { originOfLocation } from "../../src/lib/check-origin";

describe("the kind of page a free check is started from", () => {
    it.each([
        ["/", "home"],
        ["/en", "home"],
        ["/check", "check"],
        ["/en/check", "check"],
        ["/blog/ein-artikel", "blog"],
        ["/en/blog", "blog"],
        ["/vergleich/ein-werkzeug", "comparison"],
        ["/en/compare", "comparison"],
        ["/pruefen/cookie-banner", "topic"],
        ["/en/checks", "topic"],
        ["/check/abc", "other"],
        ["/example-report", "other"],
    ] as const)("%s is %s", (pathname, origin) => {
        expect(originOfLocation({ pathname, state: {} })).toBe(origin);
    });

    it("is the page that led to the form when the link said so", () => {
        expect(originOfLocation({ pathname: "/", state: { checkOrigin: "blog" } })).toBe("blog");
    });
});
