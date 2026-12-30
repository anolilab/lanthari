import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { botCheckBuildProblem } from "../../build-guard";

/*
 * A production build with the Worker's bot check on needs the widget's two variables, or nobody can sign in (`build-guard.ts`, used by `vite.config.ts`). The rule
 * is tested on the real `wrangler.jsonc`, so turning the var on or off there changes what the build demands.
 */

const wrangler = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
const key = "1x00000000000000000000AA"; // Cloudflare's public test site key, no credential.

describe("the production build and the bot check", () => {
    it("refuses a build that carries neither variable, or only one", () => {
        expect(botCheckBuildProblem(wrangler, {})).toMatch(/VITE_AUTH_CAPTCHA=1 and VITE_TURNSTILE_SITE_KEY/u);
        expect(botCheckBuildProblem(wrangler, { VITE_AUTH_CAPTCHA: "1" })).toMatch(/needs VITE_TURNSTILE_SITE_KEY in its environment/u);
        expect(botCheckBuildProblem(wrangler, { VITE_TURNSTILE_SITE_KEY: key })).toMatch(/needs VITE_AUTH_CAPTCHA=1 in its environment/u);
        expect(botCheckBuildProblem(wrangler, { VITE_AUTH_CAPTCHA: "0", VITE_TURNSTILE_SITE_KEY: key })).toMatch(/VITE_AUTH_CAPTCHA=1/u);
        expect(botCheckBuildProblem(wrangler, { VITE_AUTH_CAPTCHA: "1", VITE_TURNSTILE_SITE_KEY: "  " })).toMatch(/VITE_TURNSTILE_SITE_KEY/u);
    });

    it("lets a build with both variables through", () => {
        expect(botCheckBuildProblem(wrangler, { VITE_AUTH_CAPTCHA: "1", VITE_TURNSTILE_SITE_KEY: key })).toBeUndefined();
    });

    it("asks for nothing while the Worker's bot check is off", () => {
        expect(botCheckBuildProblem(wrangler.replace('"AUTH_CAPTCHA": "1"', '"AUTH_CAPTCHA": "0"'), {})).toBeUndefined();
    });
});
