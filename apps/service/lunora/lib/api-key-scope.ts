/** What a stored API key may do. Pure, so the Worker's identity resolver and the key list read it the same way. */

const parsed = (value: unknown): Record<string, unknown> => {
    if (typeof value === "object" && value !== null) {
        return value as Record<string, unknown>;
    }

    try {
        return typeof value === "string" ? (JSON.parse(value) as Record<string, unknown>) : {};
    } catch {
        return {};
    }
};

/** The scope a key's stored permissions grant: `run` includes `read`. Anything unreadable is `read`, the smaller one. */
export const apiKeyScope = (record: { permissions?: unknown }): "read" | "run" => {
    const granted = parsed(record.permissions)["lanthariApi"];

    return Array.isArray(granted) && granted.includes("run") ? "run" : "read";
};
