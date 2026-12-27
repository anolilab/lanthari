import { useQuery } from "@lunora/react";
import { createContext, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { Branding } from "../../../lunora/lib/logo";
import { useMe } from "./me-context";

type Listed = NonNullable<ReturnType<typeof useListed>>;

export type ClientSite = Listed["sites"][number];

export interface ClientData {
    /** The agency's name and logo, when the plan has them and they are set. */
    branding: Branding | null;
    /** True once the organisation's shard refused the client: the access ended, or the plan no longer has it. */
    ended: boolean;
    /** False until the first answer. */
    ready: boolean;
    sites: readonly ClientSite[];
}

const useListed = (organizationId: string, onError: () => void) => useQuery(api.clients.sites, {}, { onError, shardKey: organizationId });

const ClientContext = createContext<ClientData | undefined>(undefined);

/**
 * Subscribes once to the client's sites and the agency's branding; every screen of the client view reads the same live answer.
 * A refused subscription keeps its last good value, so the refusal is remembered here and wins over it: a removed client does
 * not keep looking at the sites they had.
 */
export const ClientDataProvider = ({ children }: { children: ReactNode }): ReactNode => {
    const { organizationId } = useMe();
    const [ended, setEnded] = useState(false);
    const listed = useListed(organizationId, () => {
        setEnded(true);
    });
    const [seen, setSeen] = useState(listed);

    // A new answer after a refusal is a new access (the client was invited again): the refusal is lifted.
    if (listed !== seen) {
        setSeen(listed);
        setEnded(false);
    }

    const value = useMemo<ClientData>(() => ({ branding: ended ? null : (listed?.branding ?? null), ended, ready: listed !== undefined || ended, sites: ended ? [] : (listed?.sites ?? []) }), [ended, listed]);

    return <ClientContext.Provider value={value}>{children}</ClientContext.Provider>;
};

export const useClientData = (): ClientData => {
    const data = useContext(ClientContext);

    if (!data) {
        throw new Error("useClientData is only available inside the client view.");
    }

    return data;
};
