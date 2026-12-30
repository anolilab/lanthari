import { unpinnedBaseImageOrInstall } from "./ci-rules.mjs";
import { errorWithoutStatus } from "./error-rules.mjs";
import {
    agentsWithoutClaudeLink,
    anyRejection,
    cachedRejection,
    detachedJsdoc,
    engineGlobalFetch,
    isSource,
    pipeToQuietGrep,
    privatePlanPath,
    rawControlCharacter,
    realDelayInTest,
} from "./general-rules.mjs";
import { timestampWithLooseBound } from "./test-rules.mjs";
import { liveRegionMountedWithMessage } from "./web-rules.mjs";

/** Every rule of this repository. A new one needs a case in `rules.test.mjs`; `check.mjs --update` records what it finds today. */
export default [
    agentsWithoutClaudeLink,
    anyRejection,
    cachedRejection,
    detachedJsdoc,
    engineGlobalFetch,
    errorWithoutStatus((path) => isSource(path) && path.startsWith("apps/service/lunora/")),
    liveRegionMountedWithMessage,
    pipeToQuietGrep,
    privatePlanPath("lanthari"),
    rawControlCharacter,
    realDelayInTest,
    timestampWithLooseBound,
    unpinnedBaseImageOrInstall,
];
