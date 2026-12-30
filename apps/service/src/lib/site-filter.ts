import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import type { SiteDoc } from "~/components/app/org-data";

/** What the overview counts and the list of websites filters by. A website can be in several: a partial check with something new. */
export const SITE_FILTERS = ["new", "active", "partial", "pending", "paused"] as const;

export type SiteFilter = (typeof SITE_FILTERS)[number];

export const SITE_FILTER_LABEL: Record<SiteFilter, MessageDescriptor> = {
    active: msg`aktiv geprüft`,
    new: msg`mit neuen Beobachtungen`,
    partial: msg`teilweise geprüft`,
    paused: msg`pausiert`,
    pending: msg`Nachweis ausstehend`,
};

type StateFacts = Pick<SiteDoc, "lastRun" | "paused" | "pauseReason" | "verification">;

/** The one rule for both places, so a figure on the overview and the list it leads to never disagree. */
export const matchesFilter = (site: StateFacts, filter: SiteFilter): boolean => {
    const pending = site.verification.state === "pending";
    // A website that waits for its proof is paused too, but only because of the proof.
    const paused = site.paused && !(pending && site.pauseReason === "verification");

    switch (filter) {
        case "active":
            return !pending && !paused;
        case "new":
            return (site.lastRun?.newCount ?? 0) > 0;
        case "partial":
            return site.lastRun?.state === "partial";
        case "paused":
            return paused;
        case "pending":
            return pending;
    }
};
