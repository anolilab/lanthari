/**
 * The routes better-auth's `captcha` plugin guards, in one place for both sides: `lunora/auth/index.ts` passes them to the plugin, and `./captcha.ts` attaches
 * the token to exactly these. No imports on purpose: the Worker and the browser bundle both take it.
 */
export const CAPTCHA_ENDPOINTS: ReadonlyArray<string> = ["/sign-up/email", "/sign-in/email", "/request-password-reset"];

/** The Turnstile action every auth widget asks for and the server expects, so a token minted for another action cannot be replayed here. */
export const CAPTCHA_ACTION = "lanthari_auth";
