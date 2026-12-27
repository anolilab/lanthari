/**
 * The routes better-auth's `captcha` plugin guards, in one place for both sides: `lunora/auth/index.ts` passes them to the plugin, and `./captcha.ts` attaches
 * the token to exactly these. No imports on purpose: the Worker and the browser bundle both take it.
 */
export const CAPTCHA_ENDPOINTS: ReadonlyArray<string> = ["/sign-up/email", "/sign-in/email", "/request-password-reset"];
