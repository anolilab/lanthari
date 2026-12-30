import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { PAD, PageSheet } from "~/components/landing/page-sheet";
import { buttonVariants } from "~/components/ui/button-variants";
import { cn } from "~/lib/utils";

import { CopyBlock } from "./guide-list";
import { assistantPrompts, BUNDLE_FILES, bundleSteps } from "./integrations-content";

/**
 * The download of the local plugin/skill bundle and ready-made prompts, on the public integrations page only.
 * No account is needed for the files; connecting an assistant still follows the guides below.
 */
export const AssistantBundle = (): ReactNode => {
    const { i18n, t } = useLingui();
    const steps = bundleSteps(i18n);
    const prompts = assistantPrompts(i18n);

    return (
        <PageSheet aria-labelledby="bundle-h" id="bundle">
            <div className={cn(PAD, "grid gap-8 py-12 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] min-[900px]:gap-16 min-[900px]:py-14")}>
                <div className="grid content-start gap-4">
                    <h2 className="font-display text-[clamp(1.5rem,1.1rem+1.4vw,2rem)] leading-[1.1] font-medium tracking-[-0.03em] text-balance" id="bundle-h">
                        <Trans>Plugin und fertige Fragen</Trans>
                    </h2>
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>
                            Lade das Plugin mit der Anleitung zum Arbeitsplan herunter oder kopiere die Skill-Datei einzeln. Beides braucht kein Konto. Die Anleitung liest die letzte
                            Prüfung und ändert nichts, solange du es nicht ausdrücklich verlangst.
                        </Trans>
                    </p>
                    <div className="flex flex-wrap gap-3">
                        <a className={buttonVariants()} download href={BUNDLE_FILES.zip()}>
                            <Trans>Plugin herunterladen</Trans>
                        </a>
                        <a className={buttonVariants({ variant: "outline" })} download href={BUNDLE_FILES.skill}>
                            <Trans>Nur die Skill-Datei</Trans>
                        </a>
                    </div>
                    <p className="text-caption text-muted-foreground">
                        <Trans>Die Zip-Datei enthält die Manifeste, das Logo und die Anleitung. Der Server bleibt der gehostete MCP-Server wie oben.</Trans>
                    </p>
                </div>
                <div className="grid min-w-0 gap-8">
                    <div className="grid gap-4">
                        <h3 className="font-semibold">
                            <Trans>So installierst du das Plugin</Trans>
                        </h3>
                        <ol className="grid gap-4">
                            {steps.map((step, index) => (
                                <li className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2" key={step.text}>
                                    <span aria-hidden="true" className="text-body-sm text-dim tabular-nums">
                                        {index + 1}.
                                    </span>
                                    <p className="text-body-sm">{step.text}</p>
                                </li>
                            ))}
                        </ol>
                    </div>
                    <div className="grid gap-4">
                        <h3 className="font-semibold">
                            <Trans>Fertige Fragen zum Kopieren</Trans>
                        </h3>
                        <ul className="divide-y border-y">
                            {prompts.map((entry) => (
                                <li className="grid gap-2 py-4" key={entry.id}>
                                    <p className="text-body-sm font-semibold">{entry.title}</p>
                                    <CopyBlock label={t`Frage: ${entry.title}`} mono={false} text={entry.prompt} />
                                </li>
                            ))}
                        </ul>
                        <p className="text-body-sm text-muted-foreground">
                            <Trans>Die letzte Frage startet eine Prüfung; dein Assistent fragt vorher und braucht dafür die passende Berechtigung deines Tokens.</Trans>
                        </p>
                    </div>
                </div>
            </div>
        </PageSheet>
    );
};
