import { Trans, useLingui } from "@lingui/react/macro";
import { SearchIcon, XIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ComponentProps, ReactNode } from "react";

import { PageHead } from "~/components/app/page-head";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "~/components/ui/sheet";
import { SidebarInset, SidebarTrigger } from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";
import { useMediaQuery } from "~/hooks/use-media-query";
import { Brand } from "../app/app-sidebar";

/** From here on the list keeps its columns with the details beside it; below, the details come over it from the right. */
const BESIDE = "(min-width: 85rem)";

const DETAILS_ID = "admin-details";

const rowButtonId = (id: string): string => `admin-row-${id}`;

/** What the page shows of the chosen row. */
export interface Details {
    body: ReactNode;
    /** The row's id, as its `RowButton` has it. */
    id: string;
    subtitle?: ReactNode;
    title: string;
}

/** The chosen row's details as a second white sheet beside the list, like the app's activity column. */
const DetailsAside = ({ body, id, onClose, subtitle, title }: Details & { onClose: () => void }): ReactNode => {
    const { t } = useLingui();
    const heading = useRef<HTMLHeadingElement>(null);

    // The details are far from the row in reading order: focus goes to them, and back to the row on close.
    useEffect(() => {
        heading.current?.focus();
    }, [id]);

    return (
        <aside
            aria-labelledby="admin-details-h"
            className="bg-card text-foreground sticky top-2 m-2 ms-0 flex h-[calc(100svh-1rem)] w-[22rem] shrink-0 flex-col overflow-y-auto overscroll-contain border"
            id={DETAILS_ID}
            onKeyDown={(event) => {
                if (event.key === "Escape" && !event.defaultPrevented) {
                    onClose();
                }
            }}
        >
            {/* As high as the page's own header, so the two rules under them meet. */}
            <div className="flex min-h-[6.75rem] shrink-0 items-start justify-between gap-3 border-b px-6 py-6">
                <div className="min-w-0">
                    <h2 className="font-title text-title font-semibold outline-none [overflow-wrap:anywhere]" id="admin-details-h" ref={heading} tabIndex={-1}>
                        {title}
                    </h2>
                    {subtitle === undefined ? undefined : <p className="text-body-sm text-muted-foreground mt-1 [overflow-wrap:anywhere]">{subtitle}</p>}
                </div>
                <Button aria-label={t`Schließen`} className="-mt-2 -mr-3 shrink-0" onClick={onClose} size="icon" variant="ghost">
                    <XIcon aria-hidden="true" />
                </Button>
            </div>
            <div className="px-6 pb-6">{body}</div>
        </aside>
    );
};

/** One area of the platform administration: its header and list on the white sheet, and the details of the row that was chosen. */
export const AdminPage = ({
    action,
    children,
    details,
    onClose,
    subtitle,
    title,
}: {
    action?: ReactNode;
    children: ReactNode;
    details?: Details | undefined;
    onClose?: () => void;
    subtitle?: ReactNode;
    title: string;
}): ReactNode => {
    const beside = useMediaQuery(BESIDE);
    // Back to the row the details belong to, once they are gone.
    const close = (): void => {
        const row = details === undefined ? undefined : rowButtonId(details.id);

        onClose?.();

        if (row !== undefined) {
            requestAnimationFrame(() => document.getElementById(row)?.focus());
        }
    };

    return (
        <>
            <SidebarInset className="bg-card min-w-0 md:peer-data-[variant=inset]:rounded-lg md:peer-data-[variant=inset]:border md:peer-data-[variant=inset]:shadow-none">
                <header className="bg-sidebar flex h-14 items-center gap-2 border-b px-3 md:hidden">
                    <SidebarTrigger className="size-11" />
                    <Brand />
                </header>
                {/* The same full-bleed grid as the app's sheet: the page header spans the sheet, everything else sits in the padded middle column. */}
                <main
                    className="@container grid w-full grid-cols-[1rem_minmax(0,1fr)_1rem] content-start pb-16 outline-none md:grid-cols-[2rem_minmax(0,1fr)_2rem] [&>*]:col-start-2"
                    id="main"
                    tabIndex={-1}
                >
                    <PageHead action={action} subtitle={subtitle} title={title} />
                    {children}
                </main>
            </SidebarInset>
            {beside && details ? <DetailsAside {...details} onClose={close} /> : undefined}
            {beside || details === undefined ? undefined : (
                <Sheet
                    onOpenChange={(open) => {
                        if (!open) {
                            close();
                        }
                    }}
                    open
                >
                    <SheetContent className="gap-0 overflow-y-auto overscroll-contain p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[24rem]" id={DETAILS_ID} side="right">
                        <SheetHeader className="shrink-0 border-b px-6 py-6 pr-14">
                            <SheetTitle className="font-title text-title font-semibold [overflow-wrap:anywhere]">{details.title}</SheetTitle>
                            <SheetDescription className="text-body-sm text-muted-foreground [overflow-wrap:anywhere]">{details.subtitle}</SheetDescription>
                        </SheetHeader>
                        <div className="px-6 pb-6">{details.body}</div>
                    </SheetContent>
                </Sheet>
            )}
        </>
    );
};

/** The row's name as a button that covers the whole row and opens its details. */
export const RowButton = ({ children, id, onOpen, open }: { children: ReactNode; id: string; onOpen: () => void; open: boolean }): ReactNode => (
    <button
        aria-controls={open ? DETAILS_ID : undefined}
        aria-expanded={open}
        className="text-left font-semibold [overflow-wrap:anywhere] after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring [@media(hover:hover)]:hover:underline"
        id={rowButtonId(id)}
        onClick={onOpen}
        type="button"
    >
        {children}
    </button>
);

/** One part of the details, under a hairline: what it is about and, below, its values or controls. */
export const DetailsSection = ({ children, hint, title }: { children: ReactNode; hint?: ReactNode; title: ReactNode }): ReactNode => (
    <section className="grid gap-3 border-b py-6 last:border-b-0">
        <div className="grid gap-1">
            <h3 className="text-body-md font-semibold">{title}</h3>
            {hint === undefined ? undefined : <p className="text-body-sm text-muted-foreground">{hint}</p>}
        </div>
        {children}
    </section>
);

/** Facts of the details: the name on the left, the value on the right. A fact without a value is left out. */
export const Facts = ({ items }: { items: readonly { label: ReactNode; mono?: boolean; value: ReactNode }[] }): ReactNode => (
    <dl className="text-body-sm grid gap-2 border-b py-6 last:border-b-0">
        {items
            .filter((item) => item.value !== undefined)
            .map((item, index) => (
                // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- a fixed list per page that never changes its order
                <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3" key={index}>
                    <dt className="text-muted-foreground">{item.label}</dt>
                    <dd className={item.mono ? "font-mono text-caption leading-5 [overflow-wrap:anywhere]" : "[overflow-wrap:anywhere]"}>{item.value}</dd>
                </div>
            ))}
    </dl>
);

/** A refusal or a failure, next to the control that caused it. */
export const Failure = ({ children }: { children: ReactNode }): ReactNode =>
    children === undefined ? undefined : (
        <p className="text-body-sm text-destructive font-semibold" role="alert">
            {children}
        </p>
    );

/** The search field of a list. Its label is for screen readers; what can be searched stands in the field. */
export const ListSearch = ({ id, label, ...props }: Omit<ComponentProps<typeof Input>, "type"> & { id: string; label: string }): ReactNode => (
    <div className="relative min-w-0">
        <Label className="sr-only" htmlFor={id}>
            {label}
        </Label>
        <SearchIcon aria-hidden="true" className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2" />
        <Input {...props} autoComplete="off" className="pl-11" id={id} type="search" />
    </div>
);

export const ListLoading = (): ReactNode => (
    <div aria-busy="true" className="grid gap-px">
        <span className="sr-only">
            <Trans>Lädt …</Trans>
        </span>
        <Skeleton className="h-16 rounded-none" />
        <Skeleton className="h-16 rounded-none" />
        <Skeleton className="h-16 rounded-none" />
    </div>
);
