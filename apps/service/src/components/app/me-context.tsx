import { createContext, useContext } from "react";

/** The routing key every Lunora call of an organization carries. */
export type Shard = { shardKey: string };

export interface Me {
    name: string | undefined;
    organizationId: string;
    orgRole: string | undefined;
    userId: string;
}

const MeContext = createContext<Me | undefined>(undefined);

export const MeProvider = MeContext.Provider;

/** Who is looking and which organization they are in; only valid under the `_app` layout, which gates on it. */
export const useMe = (): Me => {
    const me = useContext(MeContext);

    if (!me) {
        throw new Error("useMe is only available inside the app layout.");
    }

    return me;
};
