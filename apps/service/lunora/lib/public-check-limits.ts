/**
 * What the anonymous one-off check allows. Plain numbers and no imports, so the web layer can state them on a page without pulling in the server code of
 * `public-check.ts`, which enforces them.
 */
export const LIMITS = { dayPerVisitor: 10, globalPerMonth: 1000, hourPerVisitor: 3 } as const;

/**
 * What is kept of a free check. Every finished check is stored as a snapshot behind a long random link, for `keepDays`; a check of the same page
 * (address and language) within `reuseHours` is answered with that snapshot instead of a new run, whoever asks, and a visitor may ask for such an
 * answer `reusePerVisitorHour` times an hour (it costs no engine run, but a read). Plain numbers, so the page can state them.
 */
export const SNAPSHOT = { keepDays: 7, reuseHours: 6, reusePerVisitorHour: 30 } as const;
