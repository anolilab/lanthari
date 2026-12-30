import type { BrokenImages, ByteKind, PerformanceImage, PerformanceMetrics } from "@/lib/site-check/performance/types";

/**
 * Turns what a loaded page reported and what the browser counted on the wire into the numbers the rules read. Pure: no
 * browser, so a test feeds it recorded observer entries. The page is hostile input: every field is read as unknown, kept
 * only when it is a finite non-negative number or a short string, and every list is cut, so a page that sends a huge or
 * odd answer gets numbers of its own making at worst and never breaks the check.
 */

const MAX_ENTRIES = 500;
const MAX_TEXT = 80;
/** Where `in-page.ts` cuts an address. */
const MAX_ADDRESS = 300;
/** A long task blocks the main thread for the part of its duration over this. */
const LONG_TASK_FREE_MS = 50;
/** A shift later than this after the previous one starts a new session window. */
const SHIFT_GAP_MS = 1000;
/** A session window is at most this long. */
const SHIFT_WINDOW_MS = 5000;
const IMAGE_LIMIT = 3;
/** An image under this size is not worth shrinking. */
const OVERSIZED_MIN_BYTES = 100 * 1024;
/** An image delivered wider than this times the width it is shown at counts as oversized. */
const OVERSIZED_RATIO = 1.5;

/** One file the browser fetched, counted on the wire: the size is what was transferred, not the size after decompression. */
interface FetchedFile {
    bytes: number;
    kind: ByteKind;
    url: string;
}

/** What the browser counted while the page loaded, independent of what the page says. */
interface Tally {
    /** The images whose address answered 404, 410 or a server error, by the address the page asked for: its status. */
    failedImages: ReadonlyMap<string, number>;
    files: ReadonlyArray<FetchedFile>;
    requests: number;
}

interface Raw {
    [key: string]: unknown;
}

const isRecord = (value: unknown): value is Raw => typeof value === "object" && value !== null;

const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.slice(0, MAX_ENTRIES).filter((entry): entry is Raw => isRecord(entry)) : []);

const amount = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined);

const short = (value: unknown): string =>
    typeof value === "string"
        ? value
              .replaceAll(/[\s`]+/g, " ")
              .trim()
              .slice(0, MAX_TEXT)
        : "";

/** The last entry of a list that passes `isMatch`. The project's TypeScript library has no `findLast`. */
const lastWhere = <T>(items: ReadonlyArray<T>, isMatch: (item: T) => boolean): T | undefined => {
    for (let index = items.length - 1; index >= 0; index -= 1) {
        const item = items[index];

        if (item !== undefined && isMatch(item)) {
            return item;
        }
    }

    return undefined;
};

/** The file name of an address: its last path segment, decoded, without the query. */
const fileName = (address: string): string => {
    if (!URL.canParse(address)) {
        return "";
    }

    const segment = lastWhere(new URL(address).pathname.split("/"), (part) => part !== "") ?? "";

    try {
        return short(decodeURIComponent(segment));
    } catch {
        return short(segment);
    }
};

/** Cumulative layout shift: the largest sum of one session window, over shifts that no input caused. */
const layoutShift = (entries: ReadonlyArray<Raw>): number => {
    const shifts = entries
        .filter((entry) => entry.hadRecentInput !== true)
        .map((entry) => {
            return { time: amount(entry.time), value: amount(entry.value) };
        })
        .filter((entry): entry is { time: number; value: number } => entry.time !== undefined && entry.value !== undefined)
        // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
        .sort((a, b) => a.time - b.time);
    let best = 0;
    let sum = 0;
    let first = 0;
    let last = 0;

    for (const [index, shift] of shifts.entries()) {
        const isNewWindow = index === 0 || shift.time - last > SHIFT_GAP_MS || shift.time - first > SHIFT_WINDOW_MS;

        if (isNewWindow) {
            sum = 0;
            first = shift.time;
        }

        sum += shift.value;
        last = shift.time;
        best = Math.max(best, sum);
    }

    return Math.round(best * 1000) / 1000;
};

/** After the load event, how long blocking still counts: a page that keeps working (polling, a slider) is not usable later. */
const AFTER_LOAD_MS = 5000;

/**
 * Total blocking time between the first paint and the end of the window: of each long task, the part inside the window
 * beyond the first 50 ms. A task that starts before the first paint counts only from it.
 */
const blockingTime = (entries: ReadonlyArray<Raw>, from: number, until: number): number => {
    let total = 0;

    for (const entry of entries) {
        const start = amount(entry.start);
        const duration = amount(entry.duration);

        if (start === undefined || duration === undefined) {
            continue;
        }

        const inside = Math.min(start + duration, until) - Math.max(start, from);

        if (inside > 0) {
            total += Math.max(0, inside - LONG_TASK_FREE_MS);
        }
    }

    return Math.round(total);
};

const emptyBytes = (): Record<ByteKind, number> => {
    return { document: 0, font: 0, image: 0, other: 0, script: 0, style: 0 };
};

/** Each address once, with the largest size it was counted with, so a file the page asked for twice is not counted twice. */
const distinctFiles = (files: ReadonlyArray<FetchedFile>): FetchedFile[] => {
    const kept: FetchedFile[] = [];
    const positions = new Map<string, number>();

    for (const file of files) {
        const position = positions.get(file.url);

        if (position === undefined) {
            positions.set(file.url, kept.length);
            kept.push(file);
        } else if (file.bytes > (kept[position]?.bytes ?? 0)) {
            kept[position] = file;
        }
    }

    return kept;
};

/** The images the page shows, by address: the width delivered and the width in device pixels they are shown at. */
const shownImages = (entries: ReadonlyArray<Raw>, pixelRatio: number): Map<string, { naturalWidth: number; shownWidth: number }> => {
    const shown = new Map<string, { naturalWidth: number; shownWidth: number }>();

    for (const entry of entries) {
        const address = typeof entry.url === "string" ? entry.url : "";
        const naturalWidth = amount(entry.naturalWidth);
        const width = amount(entry.width);

        if (address !== "" && naturalWidth !== undefined && width !== undefined) {
            const known = shown.get(address);
            const shownWidth = Math.round(width * pixelRatio);

            // The same file shown twice: the larger display is the one the delivered width has to serve.
            shown.set(address, { naturalWidth, shownWidth: Math.max(known?.shownWidth ?? 0, shownWidth) });
        }
    }

    return shown;
};

const largestImages = (files: ReadonlyArray<FetchedFile>, shown: ReadonlyMap<string, { naturalWidth: number; shownWidth: number }>): PerformanceImage[] =>
    files
        .filter((file) => file.kind === "image" && !file.url.startsWith("data:"))
        // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, IMAGE_LIMIT)
        .map((file): PerformanceImage => {
            const display = shown.get(file.url);
            const naturalWidth = display?.naturalWidth ?? 0;
            const shownWidth = display?.shownWidth ?? 0;

            return {
                bytes: file.bytes,
                isOversized: file.bytes > OVERSIZED_MIN_BYTES && shownWidth > 0 && naturalWidth > shownWidth * OVERSIZED_RATIO,
                name: fileName(file.url),
                naturalWidth,
                shownWidth,
            };
        });

/** An address as the page and the browser both give it: without the fragment, and cut where the page's answer is cut. */
const comparable = (address: string): string => (address.split("#", 1)[0] ?? "").slice(0, MAX_ADDRESS);

/**
 * The images that are broken for a visitor. Two witnesses have to agree: the page shows an image element that finished without a picture,
 * and the browser saw its address answer 404, 410 or a server error. The page alone also has an image the guard refused or one that was not
 * loaded in time, and the wire alone an error answer that still held a picture, or one a script replaced with another image.
 */
const brokenImages = (entries: ReadonlyArray<Raw>, failed: ReadonlyMap<string, number>): BrokenImages => {
    const statuses = new Map([...failed].map(([address, status]) => [comparable(address), status]));
    const addresses = new Set(
        entries.filter((entry) => entry.isBroken === true && typeof entry.url === "string").map((entry) => comparable(String(entry.url))),
    );
    // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
    const broken = [...addresses].filter((address) => statuses.has(address)).sort();
    const [first] = broken;

    return { count: broken.length, name: first === undefined ? "" : fileName(first), status: first === undefined ? 0 : (statuses.get(first) ?? 0) };
};

const lcpOf = (entries: ReadonlyArray<Raw>): { element: string; time: number } | undefined => {
    const last = lastWhere(entries, (entry) => amount(entry.time) !== undefined);
    const time = amount(last?.time);

    if (last === undefined || time === undefined) {
        return undefined;
    }

    const tag = short(last.tag).toLowerCase();
    const name = typeof last.url === "string" ? fileName(last.url) : "";

    return { element: name === "" ? tag : `${tag} (${name})`, time };
};

/**
 * The numbers of one page. `raw` is the page's own answer; `tally` is what the browser counted. Undefined when the answer
 * does not have the expected shape at all.
 */
const metricsFrom = (raw: unknown, tally: Tally): PerformanceMetrics | undefined => {
    if (!isRecord(raw)) {
        return undefined;
    }

    const now = amount(raw.now);

    if (now === undefined) {
        return undefined;
    }

    const paints = list(raw.paints);
    const fcp = amount(paints.find((entry) => entry.name === "first-contentful-paint")?.time);
    const lcp = lcpOf(list(raw.lcp));
    const navigation = isRecord(raw.navigation) ? raw.navigation : {};
    const responseStart = amount(navigation.responseStart);
    const loadEnd = amount(navigation.loadEventEnd);
    const files = distinctFiles(tally.files);
    const bytes = emptyBytes();

    for (const file of files) {
        bytes[file.kind] += file.bytes;
    }

    const shown = shownImages(list(raw.images), amount(raw.pixelRatio) ?? 1);

    return {
        brokenImages: brokenImages(list(raw.images), tally.failedImages),
        bytes,
        cls: layoutShift(list(raw.shifts)),
        fcp: fcp === undefined ? undefined : Math.round(fcp),
        images: largestImages(files, shown),
        lcp: lcp === undefined ? undefined : Math.round(lcp.time),
        lcpElement: lcp?.element ?? "",
        requests: tally.requests,
        // No first paint, no blocking time: there is no point from which the page could have answered.
        ...(fcp === undefined
            ? {}
            : { tbt: blockingTime(list(raw.longTasks), fcp, Math.min(now, (loadEnd !== undefined && loadEnd > 0 ? loadEnd : now) + AFTER_LOAD_MS)) }),
        totalBytes: Object.values(bytes).reduce((sum, value) => sum + value, 0),
        ttfb: responseStart === undefined || responseStart === 0 ? undefined : Math.round(responseStart),
    };
};

export type { FetchedFile, Tally };
export { metricsFrom };
