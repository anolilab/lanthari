import type { MessageDescriptor } from "@lingui/core";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { PageLink } from "~/components/pages/page-link";
import { buttonVariants } from "~/components/ui/button-variants";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "~/components/ui/accordion";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import { cn } from "~/lib/utils";

import { faqItems } from "./faq-data";
import { HEADLINE, PAD, PageSheet, SheetTag } from "./page-sheet";

/** What a question of the sheet is made of: the question and the paragraphs of its answer. */
interface FaqItem {
    answer: readonly MessageDescriptor[];
    question: MessageDescriptor;
}

/**
 * The FAQ sheet: the heading on the left, the questions as an accordion on the right with the first one open. `aside` is a box under the heading
 * (the start page's "Noch etwas offen?"); without it the heading stays at the top. `id` is the anchor the start page links to.
 */
export const FaqSheet = ({ aside, id, items }: { aside?: ReactNode; id?: string; items: readonly FaqItem[] }): ReactNode => {
    const { i18n } = useLingui();
    const heading = (
        <>
            <SheetTag>
                <Trans>FAQ</Trans>
            </SheetTag>
            <h2 className={HEADLINE} id="faq-h">
                <Trans>Häufige Fragen.</Trans>
                <span className="text-dim block">
                    <Trans>Kurz beantwortet.</Trans>
                </span>
            </h2>
        </>
    );

    return (
        <PageSheet aria-labelledby="faq-h" id={id}>
            <div className="grid min-[900px]:grid-cols-2">
                {aside === undefined ? (
                    <div className={cn(PAD, "grid content-start justify-items-start gap-6 py-12 min-[900px]:py-14")}>{heading}</div>
                ) : (
                    <div className={cn(PAD, "flex flex-col justify-between gap-12 py-12 min-[900px]:py-14")}>
                        <div className="grid justify-items-start gap-6">{heading}</div>
                        {aside}
                    </div>
                )}
                <Accordion className="border-t min-[900px]:border-s min-[900px]:border-t-0" defaultValue={[items[0]?.question.id ?? ""]} multiple>
                    {items.map((item) => (
                        <AccordionItem className="data-open:bg-background" key={item.question.id} value={item.question.id ?? ""}>
                            <AccordionTrigger className="text-body-md items-center rounded-none border-0 px-8 py-5 hover:no-underline">
                                {i18n._(item.question)}
                            </AccordionTrigger>
                            <AccordionContent hiddenUntilFound keepMounted>
                                <div className="text-body-sm text-muted-foreground grid max-w-xl gap-3 px-8 pb-6">
                                    {item.answer.map((paragraph) => (
                                        <p key={paragraph.id}>{i18n._(paragraph)}</p>
                                    ))}
                                </div>
                            </AccordionContent>
                        </AccordionItem>
                    ))}
                </Accordion>
            </div>
        </PageSheet>
    );
};

export const Faq = (): ReactNode => (
    <FaqSheet
        aside={
            // The box is as wide as its widest line, the button's label, and never wider than its column; on a narrow screen the label wraps instead of leaving the box.
            <div className="bg-card grid w-fit max-w-full gap-2 self-start border p-5">
                <h3 className="font-title text-body-sm font-semibold">
                    <Trans>Noch etwas offen?</Trans>
                </h3>
                <p className="text-caption text-muted-foreground">
                    <Trans>Der Beispielbericht zeigt, wie ein Ergebnis aussieht.</Trans>
                </p>
                <PageLink className={cn(buttonVariants({ size: "sm" }), "mt-2 h-auto min-h-10 w-fit max-w-full py-2 text-center whitespace-normal")} page="example-report">
                    <Trans>Beispielbericht ansehen</Trans>
                </PageLink>
            </div>
        }
        id="faq"
        items={faqItems(usePaidPlansOnSale())}
    />
);
