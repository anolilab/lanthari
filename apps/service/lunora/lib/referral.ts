/**
 * The rules of the referral programme as pure functions (plan 023, step 2): what a paid period earns, how long it earns,
 * what is payable, and the small formats around them. No imports, so the browser and the tests take it as it is.
 *
 * A referrer earns 20 % of the plan's net catalog price for each paid period of a referred organisation, for 12 months from
 * its first paid period. The price is the one in `lunora/plans.ts` when the event arrives, and it is written on the row.
 */

export const COMMISSION_PERCENT = 20;

/** What is open must reach this before it is payable; a smaller amount carries over to the next month. */
export const MIN_PAYOUT_MINOR = 2500;

export const COMMISSION_MONTHS = 12;

/** The same subscription cannot pay twice within this: a second paid event inside it names the period already booked. */
export const PERIOD_GUARD_MS = 24 * 60 * 60 * 1000;

/** What an event or a stored row says about the paid period it belongs to. */
export interface PeriodFacts {
    at: number;
    orderId?: string | undefined;
    periodStart?: number | undefined;
    transactionId?: string | undefined;
}

/**
 * Whether two paid events name the same billing period. The same transaction id is the same period; two period starts less than
 * `PERIOD_GUARD_MS` apart are the same period, and further apart are two, however close the events arrive; when one of them names
 * no start, events less than `PERIOD_GUARD_MS` apart are the same period. Different transaction ids prove nothing (a first purchase
 * can name an order on one event and a transaction on the other), and neither does an equal order id: a provider may use one order
 * for every renewal of a subscription.
 */
export const samePeriod = (a: PeriodFacts, b: PeriodFacts): boolean => {
    if (a.transactionId !== undefined && a.transactionId === b.transactionId) {
        return true;
    }

    if (a.periodStart !== undefined && b.periodStart !== undefined) {
        return Math.abs(a.periodStart - b.periodStart) < PERIOD_GUARD_MS;
    }

    return Math.abs(a.at - b.at) < PERIOD_GUARD_MS;
};

/** The start a row written before `periodStart` existed names: its `periodKey` ends in `:<start>`. */
export const legacyPeriodStart = (periodKey: string | undefined): number | undefined => {
    const start = periodKey === undefined ? Number.NaN : Number(periodKey.slice(periodKey.lastIndexOf(":") + 1));

    return Number.isFinite(start) ? start : undefined;
};

/** An email as the referral checks compare it: trimmed, lowercase; undefined for text that is not one. */
export const normalizeEmail = (value: unknown): string | undefined => {
    const email = typeof value === "string" ? value.trim().toLowerCase() : "";

    return email.length > 3 && email.length <= 320 && email.includes("@") ? email : undefined;
};

/** 20 % of the net catalog price, in minor units, rounded to the nearest. */
export const commissionOf = (priceMinor: number): number => Math.round((priceMinor * COMMISSION_PERCENT) / 100);

/** The end of the commission window of an organisation whose first paid period was at `firstPaidAt`: 12 calendar months later (UTC). */
export const windowEnd = (firstPaidAt: number): number => {
    const date = new Date(firstPaidAt);

    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + COMMISSION_MONTHS, date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds());
};

/** Whether a paid period at `at` still earns for an organisation whose first one was at `firstPaidAt` (none yet: this one is the first). */
export const earnsAt = (firstPaidAt: number | undefined, at: number): boolean => firstPaidAt === undefined || at < windowEnd(firstPaidAt);

/** `YYYY-MM` in UTC: the month a payout list groups by. */
export const monthOf = (at: number): string => new Date(at).toISOString().slice(0, 7);

export const isMonth = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** What an organisation is owed but has not been paid: the ledger's total less the payouts. */
export const openMinor = (earnedMinor: number, paidMinor: number): number => earnedMinor - paidMinor;

export const isPayable = (open: number): boolean => open >= MIN_PAYOUT_MINOR;

const CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export const CODE_LENGTH = 10;

/** 10 random URL-safe characters, never a name. 64 symbols divide 256, so every one is equally likely. */
export const newCode = (): string => Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");

export const isCode = (value: unknown): value is string => typeof value === "string" && new RegExp(`^[A-Za-z0-9_-]{${CODE_LENGTH}}$`).test(value);

/** The IBAN without spaces in capitals, or undefined when it is not one (length and the mod-97 check of ISO 13616). */
export const normalizeIban = (value: string): string | undefined => {
    const iban = value.replaceAll(/\s+/g, "").toUpperCase();

    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) {
        return undefined;
    }

    const digits = [...`${iban.slice(4)}${iban.slice(0, 4)}`].map((character) => (/\d/.test(character) ? character : String(character.charCodeAt(0) - 55))).join("");
    let rest = 0;

    for (const digit of digits) {
        rest = (rest * 10 + Number(digit)) % 97;
    }

    return rest === 1 ? iban : undefined;
};

/**
 * The part of a period's commission that a refund of `refundMinor` out of a payment of `paidMinor` takes back, in whole minor
 * units, rounded down (toward zero), so a part of a minor unit stays with the partner. Both amounts are gross, as the provider
 * sends them, so the ratio does not depend on tax. A refund of the whole payment or more takes back the whole commission.
 * `undefined` when an amount is missing, not a whole number, or zero: the share is not known.
 */
export const refundShareOf = (commissionMinor: number, refundMinor: number | undefined, paidMinor: number | undefined): number | undefined => {
    if (refundMinor === undefined || paidMinor === undefined || !Number.isInteger(refundMinor) || !Number.isInteger(paidMinor) || refundMinor <= 0 || paidMinor <= 0) {
        return undefined;
    }

    return refundMinor >= paidMinor ? commissionMinor : Math.floor((commissionMinor * refundMinor) / paidMinor);
};
