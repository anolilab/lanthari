/** Reading a personal token's stored fields: `metadata` and `permissions` come back as objects or as JSON text. */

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

/** The organisation a token was made for. */
export const tokenOrganization = (record: { metadata?: unknown }): string | undefined => {
    const organizationId = parsed(record.metadata)["organizationId"];

    return typeof organizationId === "string" && organizationId !== "" ? organizationId : undefined;
};

/** Whether a token may write: `lanthari: ["read", "write"]`. */
export const tokenWrites = (record: { permissions?: unknown }): boolean => {
    const lanthari = parsed(record.permissions)["lanthari"];

    return Array.isArray(lanthari) && lanthari.includes("write");
};
