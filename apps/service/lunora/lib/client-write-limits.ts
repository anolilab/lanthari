/**
 * The write limit of the client screens, shared by the records (`client-records.ts`) and the mutations and actions (`clients.ts`). A module of
 * its own, free of imports, because the two files reach each other through a cycle and a constant of either is not yet set when the other runs.
 */
export const CLIENT_WRITE_LIMITS = { write: { kind: "token bucket", period: 60_000, rate: 30 } } as const;
