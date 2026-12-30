import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { SeverityMark } from "~/components/app/marks";
import { SEVERITY_WORD } from "~/lib/severity-word";

/** The three severity counts of a report row, each with its mark; the word is for screen readers. */
export const Counts = ({ hoch, mittel, niedrig }: { hoch: number; mittel: number; niedrig: number }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <span className="inline-flex gap-4">
            {(
                [
                    ["hoch", hoch],
                    ["mittel", mittel],
                    ["niedrig", niedrig],
                ] as const
            ).map(([level, count]) => (
                <span className="inline-flex min-w-9 items-center gap-1.5 tabular-nums" key={level}>
                    <SeverityMark level={level} />
                    <span className="sr-only">{i18n._(SEVERITY_WORD[level])}: </span>
                    {count}
                </span>
            ))}
        </span>
    );
};
