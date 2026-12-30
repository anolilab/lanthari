/**
 * The anonymous one-off check, as a function over its dependencies so it is tested without a network:
 * kill switch → address → Turnstile → the block list → a stored result of the same page → counters → engine → store. The answer is the report and the link to its
 * snapshot (`lunora/public-checks.ts`); a page checked within `SNAPSHOT.reuseHours` is answered from its snapshot, without the engine or the
 * counters. Every refusal is a fixed code.
 */
import type { CheckOrigin } from "./check-origin.js";
import type { FailureLogger } from "./failure.js";
import { errorCodeOf } from "./failure.js";
import { isOurFailure } from "./run-failure.js";
import type { EngineOutput } from "./engine.js";
import { EngineError } from "./engine.js";
import type { Metric } from "./metrics.js";
import { LIMITS, SNAPSHOT } from "./public-check-limits.js";
import { bareHostOf } from "./check-block.js";
import { normalizeSiteAddress } from "./site-address.js";

export type PublicCheckCode = "bad_address" | "bot_check_failed" | "budget_exhausted" | "engine_error" | "killed" | "rate_limited" | "robots_blocked" | "robots_unreadable" | "site_blocked" | "site_unreachable";

/** The language of the report: the visitor's own (`en`), and German for anything else, which is what the page sent before it sent a language. */
export type PublicCheckLocale = "de" | "en";

export const publicCheckLocale = (value: unknown): PublicCheckLocale => (value === "en" ? "en" : "de");

/** The report of a check, as stored: the engine's report as JSON, with the link's token (none when it could not be stored) and when it was made. */
export interface PublicCheckAnswer {
    checkedAt: number;
    /** When the link stops working; missing when the result could not be stored. */
    expiresAt?: number | undefined;
    /** The answer came from a stored result, not from a run. */
    reused: boolean;
    report: unknown;
    /** The long random part of the link to this result; missing when the result could not be stored. */
    token?: string | undefined;
}

export type PublicCheckResult = ({ ok: true; origin: string } & PublicCheckAnswer) | { code: PublicCheckCode; ok: false; status: number };

export interface PublicCheckDeps {
    /**
     * Whether the operator put this website on the block list (`public_checks.blockHost`), given as the bare host. Asked after the bot check and before any reuse, counter or
     * engine run; an answer that does not come (it rejects) refuses the check as an engine error, never lets it through, because a block that cannot be read is not one that holds.
     * Missing: nothing is blocked (the tests of the other steps).
     */
    blocked?: (host: string) => Promise<boolean>;
    /** Atomic counter: false when the limit for this key and window is used up. */
    allow: (key: string, limit: number, windowMs: number) => Promise<boolean>;
    check: (origin: string, locale: PublicCheckLocale) => Promise<EngineOutput>;
    /** Adds one to the daily counter of a metric (`lunora/metrics.ts`). Never throws and waits at most `COUNT_WAIT_MS`: a count that fails is logged and the check goes on. */
    count?: (metric: Metric) => Promise<void>;
    /**
     * The value a counter key carries for a visitor (`visitorKey`): a keyed hash, never the address (`lib/visitor-hash.ts`). It rejects when there is no secret to key it with,
     * and the check is then refused as an engine error before any counter, reuse or engine run: there is no fall back to the clear address.
     */
    hashVisitor: (visitor: string) => Promise<string>;
    killed: boolean;
    /** Operator-visible failure lines; missing in tests of the other steps. */
    log?: FailureLogger | undefined;
    monthKey: string;
    /** The stored result of this page and language no older than `since`, if there is one. */
    reuse?: (origin: string, locale: PublicCheckLocale, since: number) => Promise<{ checkedAt: number; expiresAt: number; report: unknown; token: string } | undefined>;
    /**
     * Keeps the report of a finished check and gives its snapshot; undefined when it could not be kept. When another check of the page stored its result first,
     * that snapshot stands and `keptReport` is the report its link opens. Never throws, and does not wait long.
     */
    save?: (origin: string, locale: PublicCheckLocale, report: unknown) => Promise<{ checkedAt: number; expiresAt: number; keptReport?: unknown; token: string } | undefined>;
    verifyBot: (token: string | undefined, ip: string | undefined) => Promise<boolean>;
    /** Wakes the engine for a check that is likely to follow. Called once, after the bot check, never awaited. */
    warm?: () => void;
}

/**
 * The key a visitor is counted under. An IPv4 address is one visitor; an IPv6 address is counted by its /64, because a
 * single subscriber holds a whole /64 and could otherwise rotate through billions of addresses to dodge the limits.
 */
export const visitorKey = (ip: string | undefined): string => {
    if (ip === undefined || ip === "") {
        return "unknown";
    }

    const address = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");

    if (!address.includes(":")) {
        return address;
    }

    // IPv4-mapped (::ffff:1.2.3.4) is an IPv4 visitor.
    const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);

    if (mapped) {
        return mapped[1] as string;
    }

    const [head = "", tail] = address.split("::");
    const first = head === "" ? [] : head.split(":");
    const last = tail === undefined || tail === "" ? [] : tail.split(":");
    const groups = tail === undefined ? first : [...first, ...Array.from({ length: Math.max(0, 8 - first.length - last.length) }, () => "0"), ...last];

    return `v6:${groups.slice(0, 4).map((group) => group.padStart(4, "0")).join(":")}`;
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MONTH = 31 * DAY;

export const publicCheck = async (input: { address: string; from: CheckOrigin; ip: string | undefined; locale: PublicCheckLocale; token: string | undefined }, deps: PublicCheckDeps): Promise<PublicCheckResult> => {
    if (deps.killed) {
        return { code: "killed", ok: false, status: 503 };
    }

    const address = normalizeSiteAddress(input.address);

    if (!address.ok) {
        return { code: "bad_address", ok: false, status: 400 };
    }

    if (!(await deps.verifyBot(input.token, input.ip))) {
        return { code: "bot_check_failed", ok: false, status: 403 };
    }

    // A website its operator asked us to leave alone is refused before anything else is read or run: no snapshot is reused, no counter is used, the site is not
    // touched. A refusal on request is no failure of the check, so it is counted on its own.
    if (deps.blocked) {
        let refused: boolean;

        try {
            refused = await deps.blocked(bareHostOf(address.origin) ?? "");
        } catch (error) {
            deps.log?.("free_check_block_lookup_failed", { error: errorCodeOf(error) });

            return { code: "engine_error", ok: false, status: 502 };
        }

        if (refused) {
            await deps.count?.("free_check_blocked");

            return { code: "site_blocked", ok: false, status: 422 };
        }
    }

    let visitor: string;

    try {
        const grouped = visitorKey(input.ip);

        // No address to count (a direct call to the Worker): the shared "unknown" key stands as it is.
        visitor = grouped === "unknown" ? grouped : await deps.hashVisitor(grouped);
    } catch (error) {
        deps.log?.("free_check_visitor_hash_failed", { error: errorCodeOf(error) });

        return { code: "engine_error", ok: false, status: 502 };
    }

    // Every check that is answered from a store or handed to the engine is counted once more, by the kind of page it was started from.
    const from = `free_check_from_${input.from}` as const;

    // A stored result of the same page and language within the window is the answer: the engine does not run, the hour, day and month counters are not used, and the
    // checked site is not read again. A read still costs, so a visitor has a generous counter of their own for it, taken before the row is read, not after.
    if (deps.reuse && !(await deps.allow(`pub:r:${visitor}`, SNAPSHOT.reusePerVisitorHour, HOUR))) {
        return { code: "rate_limited", ok: false, status: 429 };
    }

    const stored = await deps.reuse?.(address.origin, input.locale, Date.now() - SNAPSHOT.reuseHours * HOUR);

    if (stored) {
        await Promise.all([deps.count?.("free_check_reused"), deps.count?.(from)]);

        return { checkedAt: stored.checkedAt, expiresAt: stored.expiresAt, ok: true, origin: address.origin, report: stored.report, reused: true, token: stored.token };
    }

    // The engine may be asleep: it starts while the counters below run. Only a visitor who passed the bot check can wake it.
    deps.warm?.();

    if (!(await deps.allow(`pub:h:${visitor}`, LIMITS.hourPerVisitor, HOUR)) || !(await deps.allow(`pub:d:${visitor}`, LIMITS.dayPerVisitor, DAY))) {
        return { code: "rate_limited", ok: false, status: 429 };
    }

    if (!(await deps.allow(`pub:global:${deps.monthKey}`, LIMITS.globalPerMonth, MONTH))) {
        return { code: "budget_exhausted", ok: false, status: 503 };
    }

    // Past the bot check and all three counters: this visitor's check reaches the engine. A request the limits refused is not counted. The count of the start
    // is handed on while the engine works; the count of the outcome is awaited after the engine answered, and each wait is bounded by `COUNT_WAIT_MS`
    // (1.5 s, then the count is logged and dropped). So a root shard that does not answer delays the visitor's answer by up to that long, once.
    const started = Promise.all([deps.count?.("free_check_started"), deps.count?.(from)]);

    let output: EngineOutput;

    try {
        output = await deps.check(address.origin, input.locale);
    } catch (error) {
        const code = error instanceof EngineError ? error.code : undefined;

        if (code === undefined || isOurFailure(code)) {
            deps.log?.("free_check_engine_failed", { code: code ?? errorCodeOf(error) });
        }

        // The site's robots.txt closes it to the checker, or cannot be read: its own choice, and no failure of ours, so it is counted on its own, in one counter, and never as a failed check.
        // Two codes, because what the operator does about it differs: a section for the checker's name opens a closed site and does nothing for a file that errs.
        if (code === "robots_blocked" || code === "robots_unreadable") {
            await Promise.all([started, deps.count?.("free_check_robots_blocked")]);

            return { code, ok: false, status: 422 };
        }

        await Promise.all([started, deps.count?.("free_check_failed")]);

        if (code === "engine_refused") {
            return { code: "bad_address", ok: false, status: 400 };
        }

        return code === "site_unreachable" ? { code: "site_unreachable", ok: false, status: 422 } : { code: "engine_error", ok: false, status: 502 };
    }

    const [snapshot] = await Promise.all([deps.save?.(address.origin, input.locale, output.report), started, deps.count?.("free_check_finished")]);

    // Two checks of the page ran at once and the other one's snapshot stands: its link opens its report, so this visitor is given that report with that link.
    if (snapshot?.keptReport !== undefined) {
        return { checkedAt: snapshot.checkedAt, expiresAt: snapshot.expiresAt, ok: true, origin: address.origin, report: snapshot.keptReport, reused: true, token: snapshot.token };
    }

    return { checkedAt: snapshot?.checkedAt ?? Date.now(), expiresAt: snapshot?.expiresAt, ok: true, origin: address.origin, report: output.report, reused: false, token: snapshot?.token };
};
