/**
 * What a stored report keeps of a picture of an element (`lib/shots.ts`): its id and size, never its bytes. Free of the server's modules, so the
 * report page reads it too, and so does the engine port (`lib/engine.ts`), which the canary runs on a checkout that has no `_generated`.
 */

import type { EngineFinding } from "./findings.js";

export const MAX_SHOT_WIDTH = 600;
export const MAX_SHOT_HEIGHT = 400;
/** The id of a picture in a report and in a URL: 32 lower-case hex characters. */
export const SHOT_ID = /^[0-9a-f]{32}$/;

/** The id and size of a picture, for a box of the right shape before the image is there. */
export interface ShotImage {
    height: number;
    id: string;
    width: number;
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** A whole number from 1 to `max`, or undefined. */
export const sizeOf = (value: unknown, max: number): number | undefined =>
    typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max ? value : undefined;

/** The picture a place of a stored report names, when it has the shape; anything else is no picture. */
export const readImage = (value: unknown): ShotImage | undefined => {
    const { height, id, width } = isRecord(value) ? value : {};

    return typeof id === "string" && SHOT_ID.test(id) && sizeOf(width, MAX_SHOT_WIDTH) !== undefined && sizeOf(height, MAX_SHOT_HEIGHT) !== undefined
        ? { height: height as number, id, width: width as number }
        : undefined;
};

/** A report finding's places without their pictures: what a finding carried over from another run shows, as its pictures belong to that run's prefix. */
export const withoutImages = (finding: EngineFinding): EngineFinding => {
    const { locations } = finding;

    if (!Array.isArray(locations) || !locations.some((location) => isRecord(location) && "image" in location)) {
        return finding;
    }

    return {
        ...finding,
        locations: (locations as unknown[]).map((location) => {
            if (!isRecord(location)) {
                return location;
            }

            const { image: _image, ...rest } = location;

            return rest;
        }),
    };
};

/** At most this many pictures per run, and at most this many bytes per picture (the plan's decision). */
export const MAX_SHOTS_PER_RUN = 30;
export const MAX_SHOT_BYTES = 150 * 1024;

const MAX_PAGE = 2048;
const MAX_SELECTOR = 300;
/** The base64 of the largest picture. */
const MAX_BASE64 = Math.ceil(MAX_SHOT_BYTES / 3) * 4;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;

/** One picture as the engine sends it, decoded and checked: the page and the selector of the element it shows. */
export interface EngineShot {
    bytes: Uint8Array;
    height: number;
    page: string;
    selector: string;
    width: number;
}

/** No JPEG of an element is smaller than this: the headers and tables alone take about a hundred bytes. */
const MIN_SHOT_BYTES = 100;

/** The start marker, a plausible length, and the end marker `FF D9`: a cut-off or made-up payload is not a picture. */
const isJpeg = (bytes: Uint8Array): boolean =>
    bytes.length >= MIN_SHOT_BYTES &&
    bytes.length <= MAX_SHOT_BYTES &&
    JPEG_MAGIC.every((byte, index) => bytes[index] === byte) &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9;

const decode = (base64: string): Uint8Array | undefined => {
    if (base64.length > MAX_BASE64 || !BASE64.test(base64)) {
        return undefined;
    }

    try {
        const text = atob(base64);
        const bytes = new Uint8Array(text.length);

        for (let index = 0; index < text.length; index += 1) {
            bytes[index] = text.charCodeAt(index);
        }

        return isJpeg(bytes) ? bytes : undefined;
    } catch {
        return undefined;
    }
};

/**
 * The pictures of the engine's answer that have the shape: a JPEG of at most 150 KB and 600 by 400 pixels with a page and a selector, each
 * element once, the first `MAX_SHOTS_PER_RUN`. Anything else is left out on its own. The engine is ours, but its answer is read like any other.
 */
export const parseShots = (value: unknown): EngineShot[] => {
    if (!Array.isArray(value)) {
        return [];
    }

    const seen = new Set<string>();
    const shots: EngineShot[] = [];

    for (const entry of value.slice(0, MAX_SHOTS_PER_RUN) as unknown[]) {
        const { base64, height, mime, page, selector, width } = isRecord(entry) ? entry : {};
        const bytes = typeof base64 === "string" ? decode(base64) : undefined;
        const key = `${String(page)}\n${String(selector)}`;

        if (
            mime !== "image/jpeg" ||
            bytes === undefined ||
            typeof page !== "string" ||
            page === "" ||
            page.length > MAX_PAGE ||
            typeof selector !== "string" ||
            selector === "" ||
            selector.length > MAX_SELECTOR ||
            sizeOf(width, MAX_SHOT_WIDTH) === undefined ||
            sizeOf(height, MAX_SHOT_HEIGHT) === undefined ||
            seen.has(key)
        ) {
            continue;
        }

        seen.add(key);
        shots.push({ bytes, height: height as number, page, selector, width: width as number });
    }

    return shots;
};
