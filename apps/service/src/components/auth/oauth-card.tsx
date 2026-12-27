import type { ReactNode } from "react";

import { FOCUS_TITLE, FocusFrame } from "~/components/landing/focus-frame";

/** The frame of the two steps an MCP client's sign-in passes through: the organisation, then the consent. */
export const OAuthCard = ({ children, title }: { children: ReactNode; title: string }): ReactNode => (
    <FocusFrame labelledBy="oauth-h">
        <div className="grid gap-4">
            <h1 className={FOCUS_TITLE} id="oauth-h">
                {title}
            </h1>
            {children}
        </div>
    </FocusFrame>
);
