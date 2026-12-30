/**
 * The engine's structured comparison of the privacy policy with the measured services, read defensively for the
 * report's policy section. It carries no matching logic: the engine already decides which loaded service the
 * policy names and which short policy sentence is shown as evidence.
 */

export interface ReportPolicyService {
    confidence: "confirmed" | "unconfirmed";
    hosts: string[];
    name: string;
    snippet?: string;
    status: "missing" | "named";
}

export interface ReportPolicyServices {
    policyUrl?: string;
    services: ReportPolicyService[];
    status: "compared" | "no-policy";
}

const MAX_SERVICES = 40;
const MAX_HOSTS = 20;
const MAX_URL = 2048;
const MAX_SNIPPET = 201;
const CONFIDENCES = ["confirmed", "unconfirmed"] as const;
const STATUSES = ["missing", "named"] as const;

/** The stored comparison, or undefined when the field is absent or does not have the engine's shape. */
export const readPolicyServices = (value: unknown): ReportPolicyServices | undefined => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return undefined;
    }

    const raw = value as Record<string, unknown>;
    const status = raw["status"] === "compared" || raw["status"] === "no-policy" ? raw["status"] : undefined;

    if (status === undefined || !Array.isArray(raw["services"]) || raw["services"].length > MAX_SERVICES) {
        return undefined;
    }

    const services: ReportPolicyService[] = [];

    for (const candidate of raw["services"] as unknown[]) {
        if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) {
            return undefined;
        }

        const item = candidate as Record<string, unknown>;
        const confidence = CONFIDENCES.find((word) => word === item["confidence"]);
        const state = STATUSES.find((word) => word === item["status"]);
        const name = item["name"];
        const hosts = Array.isArray(item["hosts"]) ? item["hosts"].filter((host): host is string => typeof host === "string" && host !== "").slice(0, MAX_HOSTS) : undefined;

        if (confidence === undefined || state === undefined || typeof name !== "string" || name === "" || hosts === undefined) {
            return undefined;
        }

        const snippet = typeof item["snippet"] === "string" && item["snippet"] !== "" ? item["snippet"].slice(0, MAX_SNIPPET) : undefined;

        services.push({
            confidence,
            hosts,
            name: name.slice(0, 200),
            ...(snippet === undefined ? {} : { snippet }),
            status: state,
        });
    }

    const policyUrl = typeof raw["policyUrl"] === "string" && raw["policyUrl"] !== "" ? raw["policyUrl"].slice(0, MAX_URL) : undefined;

    return {
        ...(policyUrl === undefined ? {} : { policyUrl }),
        services,
        status,
    };
};
