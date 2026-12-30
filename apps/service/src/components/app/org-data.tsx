import { useQuery } from "@lunora/react";
import { createContext, useContext, useMemo } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { PlanLimits } from "../../../lunora/plans";
import { planById } from "../../../lunora/plans";
import { useMe } from "./me-context";

type Listed = NonNullable<ReturnType<typeof useListed>>;

/** One site as the screens use it; `id` is the document id, the rest is the stored record without secrets. */
export type SiteDoc = Listed["sites"][number]["site"];

export interface OrgData {
    /** False until the first answer of the organization's shard. */
    ready: boolean;
    limits: PlanLimits;
    plan: { id: string; name: string };
    seats: number | undefined;
    sites: readonly { pages: number; site: SiteDoc }[];
    /** When the Pro trial ends, while the trial is what gives the plan (nothing paid); else undefined. */
    trialEndsAt: number | undefined;
}

const useListed = (organizationId: string) => useQuery(api.sites.list, {}, { shardKey: organizationId });

const OrgContext = createContext<OrgData | undefined>(undefined);

/** Subscribes once to the organization's sites; every screen below reads the same live answer. */
export const OrgDataProvider = ({ children, seats }: { children: ReactNode; seats: number | undefined }): ReactNode => {
    const { organizationId } = useMe();
    const listed = useListed(organizationId);
    const plan = planById(listed?.plan);
    const value = useMemo<OrgData>(
        () => ({
            limits: listed?.planLimits ?? plan.limits,
            plan: { id: plan.id, name: plan.name },
            ready: listed !== undefined,
            seats,
            sites: listed?.sites ?? [],
            trialEndsAt: listed?.trialEndsAt,
        }),
        [listed, plan, seats],
    );

    return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
};

export const useOrgData = (): OrgData => {
    const data = useContext(OrgContext);

    if (!data) {
        throw new Error("useOrgData is only available inside the app layout.");
    }

    return data;
};
