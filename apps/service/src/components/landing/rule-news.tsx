import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { PageLink } from "~/components/pages/page-link";
import { buttonVariants } from "~/components/ui/button-variants";
import { RULE_CHANGES } from "~/content/rule-changes";
import { cn } from "~/lib/utils";

import { PAD, PageSheet, SheetHead } from "./page-sheet";

const NEWEST = RULE_CHANGES.slice(0, 2);

/** The two newest rule changes, read from the same list as the page of all changes. The entries are data kept in German. */
export const RuleNews = (): ReactNode => {
    const { i18n } = useLingui();

    return (
        <PageSheet aria-labelledby="news-h" id="ruleset">
            <SheetHead
                dim={<Trans>Du siehst es.</Trans>}
                id="news-h"
                intro={
                    <Trans>Wenn eine Regel dazukommt, sich ändert oder wegfällt, steht es mit Datum und Wirkung auf der Seite „Änderungen am Regelwerk“.</Trans>
                }
                tag={<Trans>Regelwerk</Trans>}
                title={<Trans>Das Regelwerk ändert sich.</Trans>}
            />
            {i18n.locale === "de" ? undefined : (
                <p className={cn(PAD, "text-body-sm text-muted-foreground border-t py-4")} role="note">
                    <Trans>
                        <strong>Hinweis:</strong> Die einzelnen Einträge gibt es nur auf Deutsch.
                    </Trans>
                </p>
            )}
            <div className="grid border-t min-[900px]:grid-cols-2">
                {NEWEST.map((change) => (
                    <article
                        className={cn(PAD, "grid content-start gap-4 py-8 not-first:border-t min-[900px]:not-first:border-t-0 min-[900px]:not-first:border-l")}
                        key={`${change.version}-${change.date}`}
                    >
                        <div className="text-body-sm text-muted-foreground flex items-center justify-between">
                            <time dateTime={change.date}>{i18n.date(new Date(change.date), { dateStyle: "long", timeZone: "UTC" })}</time>
                            <span className="text-foreground border px-2 py-0.5 text-xs font-medium">
                                <Trans>Version {change.version}</Trans>
                            </span>
                        </div>
                        <p className="font-display line-clamp-3 text-[1.375rem] leading-[1.25] font-medium tracking-[-0.02em] text-balance" lang="de">
                            {change.headline}
                        </p>
                    </article>
                ))}
            </div>
            <div className={cn(PAD, "border-t py-8 text-center")}>
                <PageLink className={buttonVariants({ variant: "outline" })} page="ruleset-changes">
                    <Trans>Änderungen am Regelwerk</Trans>
                </PageLink>
            </div>
        </PageSheet>
    );
};
