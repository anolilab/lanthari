import { LunoraError } from "@lunora/errors";

import { sameSitePath } from "./site-address.js";

export interface LegalPagePaths {
    imprint?: string;
    privacy?: string;
}

const KINDS = ["imprint", "privacy"] as const;

/** Applies a partial update of the owner's named legal-page paths, keeping the other key; an empty string clears one. */
export const applyLegalPageUrls = (origin: string, current: LegalPagePaths | undefined, input: LegalPagePaths): LegalPagePaths => {
    const next: LegalPagePaths = { ...current };

    for (const kind of KINDS) {
        const raw = input[kind];

        if (raw === undefined) {
            continue;
        }

        if (raw.trim() === "") {
            delete next[kind];

            continue;
        }

        const path = sameSitePath(origin, raw, 1024);

        if (path === undefined) {
            throw new LunoraError("VALIDATION_ERROR", `legalPageUrls.${kind}: the page must be an address on this site`);
        }

        next[kind] = path;
    }

    return next;
};
