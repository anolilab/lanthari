/**
 * The kind of our own page a free check was started from. A closed list: the browser says which, and a value that is none of them is `other`, so nothing a
 * client sends is ever stored. It is counted per day (`free_check_from_*`, `lib/metrics.ts`) without the checked website and without the visitor.
 */
export const CHECK_ORIGINS = ["blog", "check", "comparison", "home", "other", "topic"] as const;

export type CheckOrigin = (typeof CHECK_ORIGINS)[number];

export const checkOriginOf = (value: unknown): CheckOrigin => CHECK_ORIGINS.find((origin) => origin === value) ?? "other";
