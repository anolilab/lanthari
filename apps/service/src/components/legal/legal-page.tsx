import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { PublicFrame } from "~/components/landing/public-frame";
import { HEADLINE, PAD, PageSheet } from "~/components/landing/page-sheet";
import { cn } from "~/lib/utils";
import { uniqueIds } from "~/lib/unique-ids";

export interface LegalSection {
    body: ReactNode;
    title: string;
}

/** The anchor of a section, from its title (`Welche Daten` becomes `welche-daten`); a repeated title gets a number. */
const anchors = (titles: readonly string[]): string[] =>
    uniqueIds(
        titles.map((title) =>
            title
                .toLowerCase()
                .replaceAll("ä", "ae")
                .replaceAll("ö", "oe")
                .replaceAll("ü", "ue")
                .replaceAll("ß", "ss")
                .replaceAll(/[^a-z0-9]+/g, "-")
                .replaceAll(/^-+|-+$/g, ""),
        ),
    );

/** From this many sections on, a page opens with a list that jumps to each of them. */
const CONTENTS_FROM = 5;

/**
 * A page of the trust set (privacy, terms, imprint, sub-processors, scanning terms). A page carries the draft notice
 * until the owner has accepted its text (plan 009, Part 14 and the launch gate): pass `draft={false}` only then.
 */
export const LegalPage = ({
    draft = true,
    englishCopy,
    intro,
    sections,
    title,
    translationOf,
}: {
    draft?: boolean;
    /** Where the English reading copy of this German page is. */
    englishCopy?: string;
    intro: string;
    sections: readonly LegalSection[];
    title: string;
    /** Set on an English reading copy: the address of the German text, which is the binding one. */
    translationOf?: string;
}): ReactNode => {
    const { i18n } = useLingui();
    const lang = translationOf === undefined ? "de" : "en";
    const ids = anchors(sections.map((section) => section.title));

    return (
        <PublicFrame>
            <PageSheet className={cn(PAD, "grid grid-cols-1 gap-6 py-12 min-[900px]:py-14")}>
                {translationOf === undefined ? undefined : (
                    <p className="border-foreground text-body-sm rounded-md border p-4" lang="en" role="note">
                        <strong>Translation for reading.</strong> Only the{" "}
                        <a className="underline underline-offset-[0.2em]" href={translationOf} hrefLang="de">
                            German text
                        </a>{" "}
                        is binding. If the two differ, the German one applies.
                    </p>
                )}
                {/* The binding legal texts are German: only this chrome follows the language. */}
                {i18n.locale === "de" || translationOf !== undefined || englishCopy !== undefined ? undefined : (
                    <p className="border-foreground text-body-sm rounded-md border p-4" role="note">
                        <Trans>
                            <strong>Hinweis:</strong> Den folgenden Text gibt es nur auf Deutsch. Verbindlich ist die deutsche Fassung.
                        </Trans>
                    </p>
                )}
                {i18n.locale === "de" || englishCopy === undefined ? undefined : (
                    <p className="border-foreground text-body-sm rounded-md border p-4" lang="en" role="note">
                        This is the binding German text.{" "}
                        <a className="underline underline-offset-[0.2em]" href={englishCopy} hrefLang="en">
                            Read the English translation
                        </a>
                    </p>
                )}
                {draft ? (
                    <p className="border-foreground text-body-sm rounded-md border border-dashed p-4" role="note">
                        <strong>
                            <Trans>Entwurf.</Trans>
                        </strong>{" "}
                        <Trans>Dieser Text ist noch nicht juristisch geprüft und gilt erst nach der Freigabe durch den Betreiber.</Trans>
                    </p>
                ) : undefined}
                <div className="grid gap-6" lang={lang}>
                    <h1 className={cn(HEADLINE, "hyphens-auto")}>{title}</h1>
                    <p className="text-muted-foreground">{intro}</p>
                </div>
                {sections.length < CONTENTS_FROM ? undefined : (
                    <nav aria-labelledby="legal-contents-h" className="grid gap-2 border-y py-4">
                        <h2 className="font-title text-title font-semibold" id="legal-contents-h">
                            <Trans>Inhalt</Trans>
                        </h2>
                        <ul className="min-[640px]:columns-2 min-[640px]:gap-x-8" lang={lang}>
                            {sections.map((section, index) => (
                                <li className="break-inside-avoid" key={ids[index]}>
                                    <a className="text-body-sm inline-flex min-h-9 items-center underline underline-offset-[0.2em]" href={`#${ids[index]}`}>
                                        {section.title}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </nav>
                )}
                <div className="grid gap-6 [&_code]:wrap-anywhere" lang={lang}>
                    {sections.map((section, index) => (
                        <section className="grid gap-2" id={ids[index]} key={ids[index]}>
                            <h2 className="font-title text-title font-semibold">{section.title}</h2>
                            <div className="grid gap-2">{section.body}</div>
                        </section>
                    ))}
                </div>
            </PageSheet>
        </PublicFrame>
    );
};
