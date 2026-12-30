import cookieSameSiteNoneInsecure from "@/lib/site-check/rules/cookies/samesite-none-insecure";
import cookieSecureAll from "@/lib/site-check/rules/cookies/secure-all";
import cookieSecureMissing from "@/lib/site-check/rules/cookies/secure-missing";
import cookieSessionHttpOnly from "@/lib/site-check/rules/cookies/session-httponly";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Every rule about the attributes of cookies. They read the consent capture and belong to the technical group, so they are kept apart from the consent rules. */
const cookieRules: ReadonlyArray<RuleDefinition<ConsentCapture>> = [cookieSecureMissing, cookieSameSiteNoneInsecure, cookieSessionHttpOnly, cookieSecureAll];

export default cookieRules;
