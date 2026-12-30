import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import type { FindingStatus } from "../../../lunora/lib/finding-status";
import { notFoundAgainAt } from "../../../lunora/lib/finding-status";
import { NOT_FOUND_AGAIN_EXPLANATION, NOT_FOUND_AGAIN_LABEL } from "~/lib/finding-status";
import { checkedAt } from "~/lib/intl/messages";

interface Props {
    status: FindingStatus;
    /** When the later check ran that no longer found the finding; `null` or missing when a person set the status. */
    verifiedAt?: number | null | undefined;
}

/**
 * Under a status "erledigt" that a later check wrote: that the check did not find the finding again, with its date and, folded,
 * what that does and does not mean. Nothing for a status a person set, and nothing for any other status.
 */
export const NotFoundAgain = ({ status, verifiedAt }: Props): ReactNode => {
    const { i18n } = useLingui();
    const at = notFoundAgainAt({ status, verifiedAt });

    if (at === undefined) {
        return undefined;
    }

    return (
        <details className="max-w-[20rem] text-caption text-muted-foreground">
            <summary className="w-fit cursor-pointer underline-offset-[0.2em] [@media(hover:hover)]:hover:underline">
                {i18n._(NOT_FOUND_AGAIN_LABEL)} ({checkedAt(i18n, i18n.date(new Date(at), { dateStyle: "medium" }))})
            </summary>
            <p className="mt-1">{i18n._(NOT_FOUND_AGAIN_EXPLANATION)}</p>
        </details>
    );
};
