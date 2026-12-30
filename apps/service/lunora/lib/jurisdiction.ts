/**
 * The Durable Object jurisdiction of the whole app. `.jurisdiction("eu")` in `lunora/schema.ts` pins the Durable Objects the generated
 * worker reaches. A Durable Object name maps to a different id in each jurisdiction: a call that leaves the pin out lands on an empty,
 * un-pinned object.
 *
 * `createShardClient` follows the declaration by itself since the runtime that ships Lunora #1890 (the generated worker calls
 * `declareAppJurisdiction("eu")` when it loads, and a client without a jurisdiction reads it): the hand-written calls in `lunora/auth/index.ts`
 * pass none, and `tests/unit/jurisdiction.test.ts` observes the namespace they reach. This constant stays for `getContainer`, which takes the
 * jurisdiction as an option and without it names the engine's instance in the un-pinned namespace.
 */
import type { DurableObjectJurisdiction } from "lunorash/runtime";

export const DO_JURISDICTION: DurableObjectJurisdiction = "eu";
