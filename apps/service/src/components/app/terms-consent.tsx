import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import { can } from "../../../lunora/lib/permissions";
import { Button } from "~/components/ui/button";
import { errorMessage } from "~/lib/errors";
import { changesSince } from "~/lib/terms-changes";
import { Gate, GateBody, GateFoot } from "./gate";
import { useMe } from "./me-context";

/** The version the organisation has not agreed to, for an owner; `failed` when the server did not answer. */
const usePendingTerms = () => {
    const { organizationId, orgRole } = useMe();
    const [failed, setFailed] = useState(false);
    const mayAnswer = can(orgRole, "terms.accept");
    const pending = useQuery(api.terms_acceptance.pending, mayAnswer ? {} : "skip", { onError: () => setFailed(true), shardKey: organizationId });

    return { loading: mayAnswer && pending === undefined && !failed, pending };
};

/** Sends the owner's answer to the version they were shown; `true` once it is stored. */
const useAnswer = (version: string | undefined) => {
    const { i18n } = useLingui();
    const { organizationId } = useMe();
    const { mutate, pending: sending } = useMutation(api.terms_acceptance.answer);
    const [failure, setFailure] = useState<string>();

    const send = async (answer: "accepted" | "declined"): Promise<boolean> => {
        if (version === undefined) {
            return false;
        }

        setFailure(undefined);

        try {
            await mutate({ answer, version }, { shardKey: organizationId });

            return true;
        } catch (error) {
            setFailure(errorMessage(error, i18n));

            return false;
        }
    };

    return { failure, send, sending };
};

/** What changed since the version the organisation agreed to, and the way to the full text. */
const Changes = ({ accepted }: { accepted: string | null }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <>
            <ul className="grid list-disc gap-2 pl-5">
                {/* A section sign never stands at the end of a line without its number. */}
                {changesSince(accepted).flatMap((change) => change.points.map((point) => <li key={point.id}>{i18n._(point).replaceAll("§ ", "§\u00A0")}</li>))}
            </ul>
            <Link className="text-link w-fit underline underline-offset-[0.2em]" rel="noopener" target="_blank" to="/terms">
                <Trans>Nutzungsbedingungen lesen (neuer Tab)</Trans>
            </Link>
        </>
    );
};

/**
 * Asks the owner about a later version of the terms, once, when the app opens (§ 9 of the terms). It is a question, not a lock: "Später" and "Nicht
 * zustimmen" both lead into the app, because without an agreement the earlier terms go on.
 *
 * Only the first answer of the server opens it. The query is live, so a version that is released while someone works would otherwise replace the
 * page under their hands. An owner waits for that answer on an empty frame; when it fails, the app shows as usual.
 */
export const TermsConsent = ({ children, organizationName }: { children: ReactNode; organizationName: string | undefined }): ReactNode => {
    const { loading, pending } = usePendingTerms();
    const [asked, setAsked] = useState(pending);
    const [closed, setClosed] = useState(false);
    const { failure, send, sending } = useAnswer(asked?.version);

    if (asked === undefined && pending !== undefined) {
        setAsked(pending);
    }

    if (loading) {
        return <div aria-busy="true" className="lanthari-theme bg-background min-h-dvh" />;
    }

    if (!asked || asked.declined || closed) {
        return children;
    }

    const answer = async (given: "accepted" | "declined"): Promise<void> => {
        if (await send(given)) {
            setClosed(true);
        }
    };

    return (
        <Gate eyebrow={organizationName} title={<Trans>Neue Nutzungsbedingungen</Trans>}>
            <GateBody>
                <p>
                    <Trans>Wir haben unsere Nutzungsbedingungen geändert. Sie gelten für deine Organisation erst, wenn du zustimmst. Die wichtigsten Änderungen der neuen Fassung:</Trans>
                </p>
                <Changes accepted={asked.accepted} />
                <div className="flex flex-wrap gap-3">
                    <Button disabled={sending} onClick={() => void answer("accepted")}>
                        <Trans>Den Bedingungen zustimmen</Trans>
                    </Button>
                    <Button disabled={sending} onClick={() => void answer("declined")} variant="outline">
                        <Trans>Nicht zustimmen</Trans>
                    </Button>
                </div>
                {failure === undefined ? undefined : <p role="alert">{failure}</p>}
                <p className="text-body-sm text-muted-foreground">
                    <Trans>
                        Stimmst du nicht zu, gelten deine bisherigen Bedingungen weiter und du kannst den Dienst wie gewohnt nutzen. Wir können den Vertrag dann mit einer Frist von einem Monat zum Ende eines
                        Abrechnungszeitraums kündigen. Zustimmen kannst du auch später, in den Einstellungen unter „Abrechnung“.
                    </Trans>
                </p>
            </GateBody>
            <GateFoot>
                <button className="text-body-sm text-muted-foreground w-fit underline underline-offset-[0.2em]" disabled={sending} onClick={() => setClosed(true)} type="button">
                    <Trans>Später entscheiden</Trans>
                </button>
            </GateFoot>
        </Gate>
    );
};

/** The same offer in the billing settings, for as long as the organisation has not agreed: a "no" or a "later" is never the last word. */
export const TermsOffer = (): ReactNode => {
    const { pending } = usePendingTerms();
    const { failure, send, sending } = useAnswer(pending?.version);

    if (!pending) {
        return undefined;
    }

    return (
        <section aria-labelledby="terms-h" className="bg-card grid justify-items-start gap-4 border p-6">
            <h2 className="font-title text-title font-semibold" id="terms-h">
                <Trans>Neue Nutzungsbedingungen</Trans>
            </h2>
            <p>
                <Trans>Deine Organisation hat der neuen Fassung nicht zugestimmt. Es gelten deine bisherigen Bedingungen. Die wichtigsten Änderungen der neuen Fassung:</Trans>
            </p>
            <Changes accepted={pending.accepted} />
            <Button disabled={sending} onClick={() => void send("accepted")}>
                <Trans>Den Bedingungen zustimmen</Trans>
            </Button>
            {failure === undefined ? undefined : <p role="alert">{failure}</p>}
        </section>
    );
};
