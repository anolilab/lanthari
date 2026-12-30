/**
 * The switches of the legal area, read from the environment once and as booleans (`lib/legal-area.ts` says what each one does). Apart from
 * `legal-area.ts`, which is free of the server's modules because the engine's tests read it too.
 */
import { readEnv } from "./env.js";
import type { LegalAreaFlags } from "./legal-area.js";
import { isFlagOn } from "./legal-area.js";

type Context = { env?: Record<string, unknown> | undefined };

/** Whether customers may see and set the area (`LEGAL_AREA_ENABLED=1`); for a caller that needs no country's flag. */
export const readLegalAreaEnabled = async (ctx: Context): Promise<boolean> => isFlagOn(await readEnv(ctx, "LEGAL_AREA_ENABLED"));

export const readLegalAreaFlags = async (ctx: Context): Promise<LegalAreaFlags> => {
    const [enabled, at, ch] = await Promise.all([readLegalAreaEnabled(ctx), readEnv(ctx, "LEGAL_AREA_AT"), readEnv(ctx, "LEGAL_AREA_CH")]);

    return { enabled, rules: { at: isFlagOn(at), ch: isFlagOn(ch) } };
};
