/**
 * The two refusals the framework's error catalogue has no code for. A `LunoraError` takes its HTTP status from that catalogue and falls back to 500,
 * so `new LunoraError("PLAN_LIMIT", ...)` answered a customer who reached a limit with a server error, and counted it as one in the logs.
 * The code stays what the screens and `api/routes.ts` already switch on; only the status is added.
 */
import { LunoraError } from "@lunora/errors";

/** The HTTP status of each refusal. `api/routes.ts` answers the REST API with the same numbers. */
export const REFUSAL_STATUS = { PLAN_LIMIT: 402, RATE_LIMITED: 429 } as const;

/** The plan does not include this, or its allowance is used up. */
export const planLimitError = (message: string): LunoraError => new LunoraError("PLAN_LIMIT", message, { status: REFUSAL_STATUS.PLAN_LIMIT });

/** Asked again too soon. */
export const rateLimitedError = (message: string): LunoraError => new LunoraError("RATE_LIMITED", message, { status: REFUSAL_STATUS.RATE_LIMITED });
