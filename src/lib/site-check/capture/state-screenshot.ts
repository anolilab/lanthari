/** The limits and signature of one state screenshot: JPEG, larger than a header, at most 150 KiB. */
const MAX_STATE_SHOT_BYTES = 150 * 1024;
const MIN_STATE_SHOT_BYTES = 100;

const isStateScreenshot = (bytes: Uint8Array): boolean =>
    bytes.length > MIN_STATE_SHOT_BYTES && bytes.length <= MAX_STATE_SHOT_BYTES && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

export { isStateScreenshot, MAX_STATE_SHOT_BYTES, MIN_STATE_SHOT_BYTES };
