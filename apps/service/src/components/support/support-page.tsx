import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { ContentPage } from "~/components/agents/agent-view";
import { PublicFrame } from "~/components/landing/public-frame";

import { supportPage } from "./support-content";

export function SupportPage(): ReactNode {
    const { i18n } = useLingui();

    return (
        <PublicFrame>
            <ContentPage content={supportPage(i18n)} />
        </PublicFrame>
    );
}
