import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { PublicFrame } from "~/components/landing/public-frame";
import { HEADLINE, PAD, PageSheet, SheetTag } from "~/components/landing/page-sheet";
import { buttonVariants } from "~/components/ui/button-variants";
import { CURRENT_RULES_VERSION, RULE_CHANGES } from "~/content/rule-changes";
import { cn } from "~/lib/utils";
import { uniqueIds } from "~/lib/unique-ids";

const TITLE = msg`Änderungen am Regelwerk`;
export const RULESET_INTRO = msg`Hier steht, wann sich eine Regel der Prüfung geändert hat und was das für die Beobachtungen einer Website bedeutet.`;

/** How many earlier versions the list shows before the button that shows them all. */
const FIRST_EARLIER = 6;

/** The fragment without its `#`; an address with a broken percent escape is read as it stands instead of throwing. */
const decodeHash = (hash: string): string => {
    try {
        return decodeURIComponent(hash.slice(1));
    } catch {
        return hash.slice(1);
    }
};

type Change = (typeof RULE_CHANGES)[number];

/** The anchor of an entry: `version-19`; a second entry for the same version gets a number. */
const ANCHORS = uniqueIds(RULE_CHANGES.map(({ version }) => `version-${version}`));

const Label = ({ children }: { children: ReactNode }): ReactNode => <p className="text-label text-muted-foreground font-semibold">{children}</p>;

const Day = ({ date }: { date: string }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <time className="text-body-sm text-muted-foreground" dateTime={date}>
            {i18n.date(new Date(date), { dateStyle: "long", timeZone: "UTC" })}
        </time>
    );
};

const VersionPill = ({ version }: { version: number }): ReactNode => (
    <span className="border-foreground w-fit border px-2 py-0.5 font-mono text-xs leading-snug font-semibold whitespace-nowrap">
        <span aria-hidden="true">v{version}</span>
        <span className="sr-only">
            <Trans>Version {version}</Trans>
        </span>
    </span>
);

/** What the current version changed and what that means for observations, side by side. */
const Current = ({ change, id }: { change: Change; id: string }): ReactNode => {
    const { version } = change;

    return (
        <div className="grid border-t min-[900px]:grid-cols-2" id={id}>
            <div className={cn(PAD, "grid content-start gap-3 py-10")}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="border-foreground w-fit border px-2 py-0.5 text-xs leading-snug font-semibold">
                        <Trans>Aktuell: Version {version}</Trans>
                    </span>
                    <Day date={change.date} />
                </div>
                <h2 className="font-display text-[1.75rem] leading-[1.14] font-medium tracking-[-0.028em] text-balance wrap-anywhere max-[400px]:hyphens-auto" lang="de">
                    {change.headline}
                </h2>
                <Label>
                    <Trans>Was sich geändert hat</Trans>
                </Label>
                <p className="-mt-2" lang="de">
                    {change.summary}
                </p>
            </div>
            <div className={cn(PAD, "bg-background grid content-start gap-3 border-t py-10 min-[900px]:border-s min-[900px]:border-t-0")}>
                <Label>
                    <Trans>Wirkung auf Beobachtungen</Trans>
                </Label>
                <p className="-mt-2" lang="de">
                    {change.effect}
                </p>
            </div>
        </div>
    );
};

/** One earlier version: a line with its title that opens to the change and its effect. */
const Earlier = ({
    change,
    id,
    isOpen,
    onToggle,
}: {
    change: Change;
    id: string;
    isOpen: boolean;
    onToggle: (id: string, open: boolean) => void;
}): ReactNode => (
    <li className="border-t">
        <details className="group/row" id={id} onToggle={(event) => onToggle(id, event.currentTarget.open)} open={isOpen}>
            <summary className="[@media(hover:hover)]:hover:bg-background group-open/row:bg-background grid cursor-pointer list-none grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 px-4 py-4 transition-colors marker:content-none motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                <VersionPill version={change.version} />
                <span className="font-medium text-pretty" lang="de">
                    {change.headline}
                </span>
                <span
                    aria-hidden="true"
                    className="border-foreground size-2 rotate-45 border-e-[1.5px] border-b-[1.5px] transition-transform group-open/row:-rotate-135 motion-reduce:transition-none"
                />
                <span className="col-start-2 col-end-4 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <Day date={change.date} />
                    {change.ruleId === null ? undefined : (
                        <span className="bg-muted text-muted-foreground border px-1.5 font-mono text-xs">{change.ruleId}</span>
                    )}
                </span>
            </summary>
            <div className="bg-background grid gap-6 px-4 pb-6 min-[900px]:grid-cols-2 min-[900px]:gap-12">
                <div className="grid content-start gap-1">
                    <Label>
                        <Trans>Was sich geändert hat</Trans>
                    </Label>
                    <p lang="de">{change.summary}</p>
                </div>
                <div className="grid content-start gap-1">
                    <Label>
                        <Trans>Wirkung auf Beobachtungen</Trans>
                    </Label>
                    <p lang="de">{change.effect}</p>
                </div>
            </div>
        </details>
    </li>
);

export function RulesetChangesPage(): ReactNode {
    const { i18n } = useLingui();
    const [showAll, setShowAll] = useState(false);
    const [current, ...earlier] = RULE_CHANGES;
    const shown = showAll ? earlier : earlier.slice(0, FIRST_EARLIER);

    const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
    const hasScrolled = useRef(false);
    const toggle = (id: string, isOpen: boolean): void => {
        setOpened((previous) => {
            if (previous.has(id) === isOpen) {
                return previous;
            }

            const next = new Set(previous);

            if (isOpen) {
                next.add(id);
            } else {
                next.delete(id);
            }

            return next;
        });
    };

    // A link to `#version-N` opens that version, also when it sits behind the button.
    useEffect(() => {
        const id = decodeHash(window.location.hash);
        const index = ANCHORS.indexOf(id);

        if (index < 1) {
            return;
        }

        if (index > FIRST_EARLIER) {
            // react-doctor-disable-next-line react-hooks-js/set-state-in-effect -- the address hash exists only in the browser, so it is read once after mount
            setShowAll(true);
        }

        // react-doctor-disable-next-line react-hooks-js/set-state-in-effect -- same one-off read of the address hash after mount
        setOpened((previous) => new Set(previous).add(id));
    }, []);

    useEffect(() => {
        const [id] = opened;

        if (hasScrolled.current || id === undefined || document.getElementById(id) === null) {
            return;
        }

        hasScrolled.current = true;
        document.getElementById(id)?.scrollIntoView();
    }, [opened, showAll]);

    return (
        <PublicFrame>
            <PageSheet aria-labelledby="changes-h">
                <div className={cn(PAD, "grid gap-6 py-12 min-[900px]:py-14")}>
                    <div>
                        <SheetTag>
                            <Trans>Regelwerk</Trans>
                        </SheetTag>
                    </div>
                    <h1 className={HEADLINE} id="changes-h">
                        {i18n._(TITLE)}
                    </h1>
                    <p className="text-muted-foreground">{i18n._(RULESET_INTRO)}</p>
                    {i18n.locale === "de" ? undefined : (
                        <p className="border-foreground text-body-sm border p-4" role="note">
                            <Trans>
                                <strong>Hinweis:</strong> Die einzelnen Einträge gibt es nur auf Deutsch.
                            </Trans>
                        </p>
                    )}
                    <p>
                        <Trans>
                            Aktuell gilt Regelwerk Version <b className="font-semibold">{CURRENT_RULES_VERSION}</b>. Ändert sich das Regelwerk zwischen zwei
                            Prüfungen, können sich Beobachtungen ändern, ohne dass sich an der Seite etwas geändert hat. Der Verlauf kennzeichnet solche
                            Prüfungen, und es gehen keine Warnmails wegen neuer Beobachtungen hinaus, die nur aus einer Regeländerung kommen.
                        </Trans>
                    </p>
                </div>
                {current === undefined ? undefined : <Current change={current} id={ANCHORS[0] ?? ""} />}
                {earlier.length === 0 ? undefined : (
                    <div className={cn(PAD, "border-t py-10")}>
                        <h2 className="font-title text-title mb-4 font-semibold">
                            <Trans>Frühere Versionen</Trans>
                        </h2>
                        <ol className="border-b">
                            {shown.map((change, index) => (
                                <Earlier
                                    change={change}
                                    id={ANCHORS[index + 1] ?? ""}
                                    isOpen={opened.has(ANCHORS[index + 1] ?? "")}
                                    key={ANCHORS[index + 1]}
                                    onToggle={toggle}
                                />
                            ))}
                        </ol>
                        {showAll || earlier.length <= FIRST_EARLIER ? undefined : (
                            <div className="pt-6">
                                <button className={buttonVariants({ variant: "outline" })} onClick={() => setShowAll(true)} type="button">
                                    <Trans>Alle Versionen zeigen</Trans>
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </PageSheet>
        </PublicFrame>
    );
}
