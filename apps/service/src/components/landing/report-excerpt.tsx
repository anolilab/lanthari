import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { Lantern } from "~/components/app/marks";

import { CHECK_GROUPS } from "./check-groups";
import { Photo, Win, WinBar } from "./page-sheet";
import { Counts } from "./severity-counts";

/** The counts of the report excerpt per group of `CHECK_GROUPS`. They add up to the hero's row for the same address (2, 6, 3). */
const EXCERPT_COUNTS = {
    access: { hoch: 0, mittel: 2, niedrig: 2 },
    consent: { hoch: 1, mittel: 2, niedrig: 0 },
    doc: { hoch: 0, mittel: 1, niedrig: 1 },
    search: { hoch: 0, mittel: 1, niedrig: 0 },
    shop: { hoch: 1, mittel: 0, niedrig: 0 },
} as const satisfies Record<(typeof CHECK_GROUPS)[number]["id"], { hoch: number; mittel: number; niedrig: number }>;

/** A report excerpt next to the form, so the sentence above it shows what the visitor gets. The numbers are made up, as the footer says. */
export const ReportExcerpt = (): ReactNode => {
    const { i18n, t } = useLingui();

    return (
        <Photo className="grid content-center gap-3 px-4 py-10 min-[900px]:px-10 min-[900px]:py-14" tone="mist">
            <Win className="text-start">
                <figcaption className="sr-only">{t`Ausschnitt eines Beispielberichts mit den Ergebnissen je Gruppe`}</figcaption>
                <WinBar>
                    <Lantern />
                    <strong className="min-w-0 font-mono font-semibold [overflow-wrap:anywhere]">bergmann-raeder.example</strong>
                </WinBar>
                <ul>
                    {CHECK_GROUPS.map((group) => (
                        <li className="grid items-center gap-x-4 gap-y-1 border-t px-4 py-3 first:border-t-0 min-[360px]:grid-cols-[1fr_auto]" key={group.id}>
                            <span>{i18n._(group.title)}</span>
                            <Counts {...EXCERPT_COUNTS[group.id]} />
                        </li>
                    ))}
                </ul>
            </Win>
            <p className="text-label bg-card text-muted-foreground w-fit border px-2 py-1">
                <Trans>Ausschnitt eines Beispielberichts, die Zahlen sind erfunden.</Trans>
            </p>
        </Photo>
    );
};
