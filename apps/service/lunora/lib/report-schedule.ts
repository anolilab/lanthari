/**
 * When the monthly client report goes out and which month it covers: 07:00 on the 1st, Europe/Berlin, for the month before.
 * Berlin's clock is read through `Intl`, never as a fixed offset, so the hour stays right on both sides of the change to and
 * from summer time. Pure, so the scheduler, the claim and the tests read one calendar.
 */

const ZONE = "Europe/Berlin";
const HOUR_OF_SENDING = 7;

const formatter = new Intl.DateTimeFormat("en-US", { day: "numeric", hour: "numeric", hourCycle: "h23", minute: "numeric", month: "numeric", second: "numeric", timeZone: ZONE, year: "numeric" });

interface Local {
    day: number;
    hour: number;
    minute: number;
    month: number;
    year: number;
}

/** The wall clock of Berlin at an instant; `month` counts from 0. */
const localAt = (at: number): Local => {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(at)).map((part) => [part.type, Number(part.value)])) as Record<string, number>;

    return { day: parts["day"] ?? 1, hour: parts["hour"] ?? 0, minute: parts["minute"] ?? 0, month: (parts["month"] ?? 1) - 1, year: parts["year"] ?? 1970 };
};

/** Berlin's offset from UTC at an instant, in milliseconds. */
const offsetAt = (at: number): number => {
    const local = localAt(at);

    return Date.UTC(local.year, local.month, local.day, local.hour, local.minute) - Math.floor(at / 60_000) * 60_000;
};

/** The instant at which Berlin's clock shows the given date and time (`month` from 0, and it may run past 11). */
const berlinInstant = (year: number, month: number, day: number, hour: number, minute: number): number => {
    const guess = Date.UTC(year, month, day, hour, minute);
    const first = guess - offsetAt(guess);
    const second = guess - offsetAt(first);

    // Near a change of the clock the first offset can be the wrong side of it; the second reading settles it.
    return second;
};

/** The first 07:00 on a 1st of a month, in Berlin, strictly after `now`. */
export const nextReportAt = (now: number): number => {
    const local = localAt(now);

    for (let step = 0; step < 3; step += 1) {
        const at = berlinInstant(local.year, local.month + step, 1, HOUR_OF_SENDING, 0);

        if (at > now) {
            return at;
        }
    }

    throw new Error("no report time found");
};

/** The month a report sent at `sendAt` covers: the one before Berlin's month at that instant, as `YYYY-MM`. */
export const reportMonthOf = (sendAt: number): string => {
    const local = localAt(sendAt);
    const date = new Date(Date.UTC(local.year, local.month - 1, 1));

    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** The instants a `YYYY-MM` covers in Berlin: from midnight of the 1st to midnight of the next 1st (not included). */
export const monthWindow = (month: string): { end: number; start: number } => {
    const [year, number] = month.split("-").map(Number) as [number, number];

    return { end: berlinInstant(year, number, 1, 0, 0), start: berlinInstant(year, number - 1, 1, 0, 0) };
};

/** "November 2026" / "November 2026" in the reader's language. */
export const monthLabel = (locale: "de" | "en", month: string): string => {
    const [year, number] = month.split("-").map(Number) as [number, number];

    return new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC", year: "numeric" }).format(new Date(Date.UTC(year, number - 1, 15)));
};
