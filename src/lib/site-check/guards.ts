/** Whether a value read from a request body or a page's answer is a plain object: not `null`, not an array. */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export { isRecord };
