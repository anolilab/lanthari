import { Trans, useLingui } from "@lingui/react/macro";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import type { FormEvent, ReactNode } from "react";
import { useId } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { toBlogLocale } from "~/lib/blog/posts";
import { originOfLocation } from "~/lib/check-origin";
import { pagePath } from "~/lib/pages/entries";
import { cn } from "~/lib/utils";

/**
 * The free check's entry: a form into `/check`, where the check itself lives (it needs the bot check). With JavaScript the
 * form navigates there and asks the page to start the check right away; the request travels in the history state, not in the
 * address, so a link cannot start a check for whoever opens it. Without JavaScript it is a plain GET form: the page opens
 * with the typed `address` in its field and waits for the visitor to press the button. The hero and the closing sheet both
 * use it, each with its own field id. `embedded` is for a block whose own text already says the check is one-off and needs no account:
 * the line under the form then keeps only the note on the abuse protection.
 *
 * Password managers (Dashlane, for one) tag a form and its fields with `data-*` attributes before React hydrates, which React
 * reports as a mismatch. The attributes are harmless, so the form, the field and the button opt out of that one warning.
 */
export const CheckForm = ({ className, embedded = false, label }: { className?: string; embedded?: boolean; label?: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const checkPath = pagePath(toBlogLocale(i18n.locale), "check");
    const id = useId();
    const navigate = useNavigate();
    const checkOrigin = useLocation({ select: originOfLocation });

    const start = (event: FormEvent<HTMLFormElement>): void => {
        const address = new FormData(event.currentTarget).get("address");

        if (typeof address !== "string" || address.trim() === "") {
            return;
        }

        event.preventDefault();
        void navigate({ search: { address: address.trim() }, state: { autostart: true, checkOrigin }, to: toBlogLocale(i18n.locale) === "en" ? "/en/check" : "/check" });
    };

    return (
        <form action={checkPath} className={cn("grid w-full max-w-130 gap-3", className)} method="get" onSubmit={start} suppressHydrationWarning>
            <label className="text-caption text-muted-foreground font-medium" htmlFor={id}>
                <Trans>Adresse deiner Website</Trans>
            </label>
            <div className="grid gap-2 min-[560px]:grid-cols-[1fr_auto]">
                <Input
                    autoCapitalize="none"
                    autoComplete="url"
                    autoCorrect="off"
                    id={id}
                    inputMode="url"
                    name="address"
                    placeholder={t`deine-seite.de`}
                    required
                    spellCheck={false}
                    suppressHydrationWarning
                    type="text"
                />
                <Button className="max-[559px]:w-full" suppressHydrationWarning type="submit">
                    {label ?? <Trans>Seite prüfen</Trans>}
                    <ArrowRightIcon aria-hidden="true" />
                </Button>
            </div>
            <p className="text-caption text-muted-foreground">
                {embedded ? <Trans>Ein Missbrauchsschutz läuft im Hintergrund.</Trans> : <Trans>Einmalige Prüfung, ohne Konto. Ein Missbrauchsschutz läuft im Hintergrund.</Trans>}
            </p>
            <p className="text-caption text-muted-foreground" data-check-notice="">
                <Trans>
                    Es gelten die{" "}
                    <Link className="text-link underline underline-offset-[0.2em]" to="/terms">
                        Nutzungsbedingungen
                    </Link>{" "}
                    (Prüfung ohne Konto).
                </Trans>
            </p>
        </form>
    );
};
