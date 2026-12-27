import type { LoggedInScan } from "@/lib/site-check/login/types";
import a11yLoggedInNotChecked from "@/lib/site-check/rules/login/logged-in-not-checked";
import a11yLoggedInRead from "@/lib/site-check/rules/login/logged-in-read";
import a11yLoggedInViolation from "@/lib/site-check/rules/login/logged-in-violation";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Every rule that runs on the pages behind a login. Kept apart from the accessibility registry because the input differs. */
const loginRules: ReadonlyArray<RuleDefinition<LoggedInScan>> = [a11yLoggedInViolation, a11yLoggedInNotChecked, a11yLoggedInRead];

/**
 * The rules whose findings settle by the pages the login step read (`inventory.ruleJudged`), not by the page loader's: a finding of
 * one stays as it was when the login did not succeed. The service lists the same ids (`LOGIN_JUDGED_RULES`); a test compares them.
 */
const LOGIN_JUDGED_RULES: ReadonlyArray<string> = ["a11y-logged-in-violation"];

export default loginRules;
export { LOGIN_JUDGED_RULES };
