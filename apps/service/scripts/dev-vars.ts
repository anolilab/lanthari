/**
 * A value from `.dev.vars`, without its quotes; an empty value is none. For the scripts and tests that start or call the
 * engine and must hold the same `ENGINE_SECRET` as the service, which reads the same file.
 */
import { existsSync, readFileSync } from "node:fs";

import { assignments } from "./setup";

const DEV_VARS = new URL("../.dev.vars", import.meta.url);

export const devVar = (name: string): string | undefined => {
    if (!existsSync(DEV_VARS)) {
        return undefined;
    }

    const value = assignments(readFileSync(DEV_VARS, "utf8")).get(name)?.replace(/^"(.*)"$/, "$1");

    return value === undefined || value === "" ? undefined : value;
};

/** The secret for a call to an engine started elsewhere: the environment first, as `ENGINE_URL` is, then `.dev.vars`. */
export const engineSecret = (): string | undefined => {
    const fromEnv = process.env["ENGINE_SECRET"];

    return fromEnv === undefined || fromEnv === "" ? devVar("ENGINE_SECRET") : fromEnv;
};
