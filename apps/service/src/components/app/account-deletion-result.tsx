import { Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { buttonVariants } from "~/components/ui/button-variants";
import { Gate, GateBody } from "./gate";

/** `/auth/account-deletion`: where the link in the mail that confirms deleting an account ends (`lunora/auth/index.ts`), said in words instead of an error's JSON. */
export const AccountDeletionResult = ({ result }: { result: unknown }): ReactNode => {
    if (result === "done") {
        return (
            <Gate title={<Trans>Dein Konto ist gelöscht</Trans>}>
                <GateBody>
                    <p>
                        <Trans>Du bist abgemeldet. Sicherungen enthalten Kopien noch bis zu 30 Tage, danach sind auch sie weg.</Trans>
                    </p>
                    <Link className={buttonVariants({ variant: "outline" })} to="/">
                        <Trans>Zur Startseite</Trans>
                    </Link>
                </GateBody>
            </Gate>
        );
    }

    if (result === "sign-in") {
        return (
            <Gate title={<Trans>Melde dich zuerst an</Trans>}>
                <GateBody>
                    <p>
                        <Trans>Zum Löschen musst du in diesem Browser angemeldet sein. Melde dich an und öffne danach den Link in der Mail noch einmal. Hast du dein Konto gerade schon gelöscht, ist nichts mehr zu tun.</Trans>
                    </p>
                    <Link className={buttonVariants()} params={{ view: "sign-in" }} to="/auth/$view">
                        <Trans>Anmelden</Trans>
                    </Link>
                </GateBody>
            </Gate>
        );
    }

    return (
        <Gate title={<Trans>Das hat nicht geklappt</Trans>}>
            <GateBody>
                <p>
                    <Trans>Der Link hat dein Konto nicht gelöscht: Er ist abgelaufen oder schon benutzt, oder etwas ist schiefgegangen. Fordere in der App unter „Konto löschen“ eine neue Mail an.</Trans>
                </p>
                <Link className={buttonVariants()} to="/dashboard">
                    <Trans>Zur App</Trans>
                </Link>
            </GateBody>
        </Gate>
    );
};
