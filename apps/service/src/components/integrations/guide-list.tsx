import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowUpRightIcon, ChevronDownIcon } from "lucide-react";
import { useEffect } from "react";
import type { ReactNode, ToggleEvent } from "react";

import { Code } from "~/components/landing/code";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import { useCopied } from "~/lib/clipboard";
import { copyLabel } from "~/lib/intl/messages";

import type { Guide } from "./integrations-content";

const COPIED_MS = 3000;
const PREFIX = "guide-";

/** Text with `code` between backticks. */
const Inline = ({ text }: { text: string }): ReactNode => text.split("`").map((part, index) => (index % 2 === 1 ? <Code key={`${index.toString()}-${part}`}>{part}</Code> : part));

/** Something to copy, with its own button. `label` names it for a screen reader. */
export const CopyBlock = ({ label, mono = true, text }: { label: string; mono?: boolean; text: string }): ReactNode => {
    const { i18n } = useLingui();
    const [copied, copy] = useCopied(COPIED_MS);

    return (
        <div className="bg-tint grid min-w-0 gap-3 p-4">
            {mono ? (
                <pre className="text-caption max-h-80 overflow-y-auto font-mono whitespace-pre-wrap [overflow-wrap:anywhere]" tabIndex={text.split("\n").length > 14 ? 0 : undefined}>
                    <code translate="no">{text}</code>
                </pre>
            ) : (
                <p className="text-body-sm">{text}</p>
            )}
            <Button aria-label={copyLabel(i18n, label, copied !== false)} className="justify-self-start" onClick={() => void copy(text)} size="sm" type="button" variant="outline">
                {copied ? <Trans>Kopiert</Trans> : <Trans>Kopieren</Trans>}
            </Button>
        </div>
    );
};

const openGuideOf = (hash: string): void => {
    const target = hash.startsWith(`#${PREFIX}`) ? document.getElementById(hash.slice(1)) : null;
    const guide = target?.closest("details");

    // The settings page keeps the guides inside a disclosure of its own.
    for (let details = guide; details; details = details.parentElement?.closest("details")) {
        details.open = true;
    }

    guide?.scrollIntoView({ block: "start" });
};

/** Puts a guide's address into the bar when it opens, and takes it out when that guide closes. The browser's own method, not the router's copy
 * on `history`, which would load the page's data again for each guide; `history.state` is the router's and stays. */
const onToggle = (event: ToggleEvent<HTMLDetailsElement>): void => {
    const id = event.currentTarget.dataset["guide"] ?? "";
    const { hash, pathname, search } = globalThis.location;

    if (event.currentTarget.open ? hash === `#${id}` : hash !== `#${id}`) {
        return;
    }

    History.prototype.replaceState.call(globalThis.history, globalThis.history.state, "", `${pathname}${search}${event.currentTarget.open ? `#${id}` : ""}`);
};

/**
 * Guides one under the other, each a native disclosure: its text is in the page without JavaScript, and the address `#guide-<id>` sits inside it,
 * so a browser opens it for a link by itself. The effect does the same for a browser that does not, and for a link within the page.
 */
export const GuideList = ({ guides }: { guides: readonly Guide[] }): ReactNode => {
    const { t } = useLingui();

    useEffect(() => {
        const open = (): void => openGuideOf(globalThis.location.hash);

        open();
        globalThis.addEventListener("hashchange", open);

        return () => globalThis.removeEventListener("hashchange", open);
    }, []);

    return (
        <div className="divide-y border-y">
            {guides.map((guide) => (
                // The browser may have opened it for the address before React takes over.
                <details className="group/guide scroll-mt-24" data-guide={`${PREFIX}${guide.id}`} key={guide.id} onToggle={onToggle} suppressHydrationWarning>
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 [&::-webkit-details-marker]:hidden [@media(hover:hover)]:hover:bg-background">
                        <span className="min-w-0">
                            <span className="text-body-md block font-semibold">{guide.name}</span>
                            <span className="text-body-sm text-muted-foreground block">{guide.purpose}</span>
                        </span>
                        <ChevronDownIcon aria-hidden="true" className="size-5 shrink-0 group-open/guide:rotate-180" />
                    </summary>
                    <div className="grid min-w-0 scroll-mt-44 grid-cols-[minmax(0,1fr)] gap-5 pt-1 pb-8" id={`${PREFIX}${guide.id}`}>
                        {guide.listing === undefined ? undefined : (
                            <a className={buttonVariants({ className: "justify-self-start" })} href={guide.listing} rel="noreferrer" target="_blank">
                                <Trans>Mit {guide.name} verbinden</Trans>
                                <ArrowUpRightIcon aria-hidden="true" />
                            </a>
                        )}
                        <ol className="grid min-w-0 gap-4">
                            {guide.steps.map((step, index) => (
                                <li className="grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2" key={step.text}>
                                    <span aria-hidden="true" className="text-body-sm text-dim tabular-nums">
                                        {index + 1}.
                                    </span>
                                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
                                        <p className="text-body-sm">
                                            <Inline text={step.text} />
                                        </p>
                                        {step.code === undefined ? undefined : <CopyBlock label={t`Schritt ${index + 1}`} text={step.code} />}
                                    </div>
                                </li>
                            ))}
                        </ol>
                        {guide.prompt === undefined ? undefined : (
                            <div className="grid gap-2">
                                <p className="text-body-sm font-semibold">
                                    <Trans>Deine erste Frage an den Assistenten</Trans>
                                </p>
                                <CopyBlock label={t`Erste Frage`} mono={false} text={guide.prompt} />
                            </div>
                        )}
                        {guide.note === undefined ? undefined : (
                            <p className="text-body-sm text-muted-foreground">
                                <Inline text={guide.note} />
                            </p>
                        )}
                        {guide.links === undefined ? undefined : (
                            <ul className="flex flex-wrap gap-x-6 gap-y-2">
                                {guide.links.map((link) => (
                                    <li key={link.href}>
                                        <a className="text-body-sm font-semibold underline underline-offset-[0.2em]" href={link.href}>
                                            {link.label}
                                        </a>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </details>
            ))}
        </div>
    );
};
