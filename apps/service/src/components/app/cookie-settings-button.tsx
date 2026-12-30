import { Trans } from "@lingui/react/macro";
import { useSetActiveUI } from "c15t/react";
import type { ComponentProps, ReactNode } from "react";

/**
 * Reopens the consent dialog. Withdrawing consent has to be as easy as giving it (Art. 7 Abs. 3 DSGVO), so every frame carries one.
 * Other props pass through, so a menu item can render it (`render={<CookieSettingsButton />}`).
 */
export const CookieSettingsButton = ({ icon, onClick, ...props }: Omit<ComponentProps<"button">, "children" | "type"> & { icon?: ReactNode }): ReactNode => {
    const setActiveUI = useSetActiveUI();

    return (
        <button
            {...props}
            onClick={(event) => {
                onClick?.(event);
                setActiveUI("dialog");
            }}
            type="button"
        >
            {icon}
            <Trans>Cookie-Einstellungen</Trans>
        </button>
    );
};
