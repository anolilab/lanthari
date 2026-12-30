/**
 * A production build that would lock everyone out.
 *
 * `AUTH_CAPTCHA` is a var of the Worker (`wrangler.jsonc`); the page only shows the Turnstile widget when the build inlined `VITE_AUTH_CAPTCHA=1` and the site
 * key `VITE_TURNSTILE_SITE_KEY`. With the var on and either missing, the server refuses every sign-up, sign-in and password reset while the page offers no way
 * to pass, and the free check is refused as well. Vite reads these at build time, so a deploy that forgets to export them ships the lock-out; this is what
 * stops that build. The check is read from the same file the deploy reads.
 */
const botCheckBuildProblem = (wranglerConfig: string, env: Readonly<Record<string, string | undefined>>): string | undefined => {
    if (!/"AUTH_CAPTCHA"\s*:\s*"1"/u.test(wranglerConfig)) {
        return undefined;
    }

    const missing = [env["VITE_AUTH_CAPTCHA"] === "1" ? "" : "VITE_AUTH_CAPTCHA=1", (env["VITE_TURNSTILE_SITE_KEY"] ?? "").trim() === "" ? "VITE_TURNSTILE_SITE_KEY" : ""].filter(
        Boolean,
    );

    return missing.length === 0
        ? undefined
        : `wrangler.jsonc sets AUTH_CAPTCHA to "1", so this production build needs ${missing.join(" and ")} in its environment: without it nobody can sign in and the free check is refused. Export them (see docs/deploy-env.md) and build again.`;
};

export { botCheckBuildProblem };
