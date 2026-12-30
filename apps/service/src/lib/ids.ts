import type { Id } from "../../lunora/_generated/dataModel";

/**
 * Where a string from the address or from a prop becomes a typed id, so no call site needs a cast. The browser cannot tell a
 * real id from any other string; the server checks every id (`v.id`) and answers an unknown one with an error the screens already show.
 */
export const asSiteId = (value: string): Id<"sites"> => value as Id<"sites">;

export const asRunId = (value: string): Id<"runs"> => value as Id<"runs">;

export const asClientId = (value: string): Id<"clients"> => value as Id<"clients">;
