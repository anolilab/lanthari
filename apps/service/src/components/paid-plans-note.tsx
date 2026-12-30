import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";

import { PAID_PLANS_LATER, PAID_PLANS_LATER_PUBLIC } from "./paid-plans-text";

/** The sentence that follows a text naming a paid plan while none can be bought; nothing once they are on sale. Plain text with a space before it, so it goes inside a paragraph. */
export const PaidPlansNote = ({ audience = "public" }: { audience?: "app" | "public" }): ReactNode => {
    const { i18n } = useLingui();

    return usePaidPlansOnSale() ? undefined : ` ${i18n._(audience === "app" ? PAID_PLANS_LATER : PAID_PLANS_LATER_PUBLIC)}`;
};
