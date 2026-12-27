import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { LEGAL_AREAS, suggestLegalArea } from "../../../lunora/lib/legal-area";
import type { LegalArea } from "../../../lunora/lib/legal-area";
import type { BfsgScope } from "../../../lunora/lib/bfsg-scope";
import { Field } from "~/components/app/field";
import { SettingsPanel } from "~/components/app/settings-group";
import { OptionSelect } from "~/components/ui/option-select";
import type { AccessibilityLaw } from "~/lib/accessibility-law";
import { BFSG_SCOPE_LABEL } from "~/lib/bfsg-scope-label";
import { LEGAL_AREA_LABEL } from "~/lib/legal-area-label";

/** What the scope question says for each law it can be about: one answer (`bfsgScope`), worded for the BFSG or the BaFG. */
const LAW_COPY = {
    bafg: {
        body: (
            <Trans>
                Das BaFG gilt für Dienstleistungen im elektronischen Geschäftsverkehr, die für Verbraucher nach dem 28. Juni 2025 erbracht werden (§ 2 Abs. 2 Z 6
                BaFG). Kleinstunternehmen, die Dienstleistungen anbieten, sind von den Barrierefreiheitsanforderungen nach § 4 Abs. 3 BaFG ausgenommen (§ 6 Abs. 1
                BaFG). Als Kleinstunternehmen nennt § 3 Z 19 BaFG weniger als zehn Beschäftigte und Grenzen von höchstens 2 Millionen Euro für Jahresumsatz und
                Jahresbilanzsumme. Für Websites verlangt Anlage 1 (3. Abschnitt), sie wahrnehmbar, bedienbar, verständlich und robust zu gestalten, und nennt keine
                technische Norm wie WCAG. Ob das BaFG für deine Website gilt, musst du selbst klären.
            </Trans>
        ),
        hint: (
            <Trans>
                Deine Antwort legt fest, wie schwer wir Beobachtungen zur Barrierefreiheit einstufen und wie wir sie formulieren: Gilt das BaFG nach deiner Angabe
                nicht, ist der Schweregrad eine Stufe niedriger und die Behebung empfohlen. Das ist keine Rechtsberatung.
            </Trans>
        ),
        label: msg`Gilt das BaFG für diese Website?`,
        summary: <Trans>Was das BaFG sagt</Trans>,
    },
    bfsg: {
        body: (
            <Trans>
                Das BFSG gilt für Dienstleistungen, die für Verbraucher erbracht werden, zum Beispiel im elektronischen Geschäftsverkehr (§ 1 Abs. 3 BFSG). § 3 Abs. 3
                BFSG nimmt Kleinstunternehmen, die Dienstleistungen anbieten, von § 3 Abs. 1 BFSG aus; als Kleinstunternehmen gilt, wer weniger als zehn Personen
                beschäftigt und höchstens 2 Millionen Euro Jahresumsatz oder Bilanzsumme hat (§ 2 Nr. 17 BFSG). Ob das auch für die Informationen nach § 14 Abs. 1 Nr.
                2 BFSG gilt, musst du selbst klären.
            </Trans>
        ),
        hint: (
            <Trans>
                Deine Antwort legt fest, wie schwer wir Beobachtungen zur Barrierefreiheit einstufen und wie wir sie formulieren: Gilt das BFSG nach deiner Angabe
                nicht, ist der Schweregrad eine Stufe niedriger und die Behebung empfohlen; die Beobachtungen zur Informationsseite eines Kleinstunternehmens bleiben,
                wie sie sind. Das ist keine Rechtsberatung.
            </Trans>
        ),
        label: msg`Gilt das BFSG für diese Website?`,
        summary: <Trans>Was das BFSG sagt</Trans>,
    },
} as const;

/**
 * The one question about the accessibility law of a website, in the words of the law that applies to it (`law`). A site whose own
 * country's rules take the BFSG's place (`none`) is not asked; the panel says so instead.
 */
export const AccessibilityScopeField = ({ law, onChange, value }: { law: AccessibilityLaw; onChange: (scope: BfsgScope) => void; value: BfsgScope }): ReactNode => {
    const { i18n } = useLingui();

    if (law === "none") {
        return (
            <SettingsPanel>
                <p className="text-body-sm text-muted-foreground">
                    <Trans>
                        Für eine Website mit dem Rechtsraum Schweiz fragen wir nicht nach dem BFSG: Art. 6 BehiG nennt keine technische Norm, und die Beobachtungen
                        zur Barrierefreiheit laufen ohne rechtliche Schwere. Deine frühere Antwort bleibt gespeichert und gilt wieder, wenn der Rechtsraum ein anderer
                        ist.
                    </Trans>
                </p>
            </SettingsPanel>
        );
    }

    const copy = LAW_COPY[law];

    return (
        <SettingsPanel>
            <Field
                hint={
                    <>
                        {copy.hint}{" "}
                        <Trans>Die Angabe gilt für jede Seite ab ihrer nächsten Prüfung. Beobachtungen früherer Prüfungen bleiben bis dahin, wie sie waren.</Trans>
                    </>
                }
                id="s-bfsg"
                label={i18n._(copy.label)}
            >
                <OptionSelect<BfsgScope> aria-describedby="s-bfsg-hint" id="s-bfsg" onValueChange={onChange} value={value}>
                    {(["unknown", "applies", "micro-enterprise", "no-consumer-service"] as const).map((option) => (
                        <option key={option} value={option}>
                            {i18n._(BFSG_SCOPE_LABEL[option])}
                        </option>
                    ))}
                </OptionSelect>
            </Field>
            <details className="text-body-sm">
                <summary className="w-fit cursor-pointer font-semibold underline-offset-[0.2em] [@media(hover:hover)]:hover:underline">{copy.summary}</summary>
                <p className="text-muted-foreground mt-2">{copy.body}</p>
            </details>
        </SettingsPanel>
    );
};

/**
 * The country whose law binds a website, with what the owner has to know about the choice: the suggestion the address gives, a country
 * without rules of its own yet, and, for a Swiss site, the statement about people in the EU. Shown only while the legal area is on.
 */
export const LegalAreaField = ({
    area,
    euTarget,
    host,
    onAreaChange,
    onEuTargetChange,
    ownRules,
}: {
    area: LegalArea;
    euTarget: boolean;
    host: string;
    onAreaChange: (area: LegalArea) => void;
    onEuTargetChange: (euTarget: boolean) => void;
    /** Whether each country has rules of its own yet. */
    ownRules: { at: boolean; ch: boolean };
}): ReactNode => {
    const { i18n, t } = useLingui();
    // The address only suggests an area: it is shown beside the field and never goes into the draft.
    const suggestedArea = suggestLegalArea(host);
    const suggestedLabel = i18n._(LEGAL_AREA_LABEL[suggestedArea]);
    // A country whose own rules are not on yet: the German rules are marked "does not apply" and nothing takes their place.
    const chosenLabel = i18n._(LEGAL_AREA_LABEL[area]);
    const hasNoOwnRules = area !== "de" && !ownRules[area];

    return (
        <SettingsPanel>
            <Field
                hint={
                    <>
                        <Trans>
                            Deine Angabe legt fest, welche Prüfungen für diese Website gelten: Prüfungen, die auf deutschem Recht beruhen, laufen bei Österreich und der
                            Schweiz nicht; der Bericht führt sie unter „Trifft im Rechtsraum … nicht zu“ auf. Die Endung der Adresse entscheidet nicht darüber, welches
                            Recht für dich gilt. Das ist keine Rechtsberatung.
                        </Trans>
                        {suggestedArea !== "de" && suggestedArea !== area ? (
                            <>
                                {" "}
                                <Trans>Die Endung deiner Adresse deutet auf das Land {suggestedLabel} hin. Das ist ein Vorschlag, den du selbst bestätigen musst.</Trans>
                            </>
                        ) : undefined}
                        {hasNoOwnRules ? (
                            <>
                                {" "}
                                <Trans>
                                    Für den Rechtsraum {chosenLabel} sind noch keine eigenen Prüfungen aktiv, und die Prüfungen nach deutschem Recht sind als „trifft nicht zu“
                                    markiert.
                                </Trans>
                            </>
                        ) : undefined}
                    </>
                }
                id="s-legal-area"
                label={t`Welches Recht gilt für diese Website?`}
            >
                <OptionSelect<LegalArea> aria-describedby="s-legal-area-hint" id="s-legal-area" onValueChange={onAreaChange} value={area}>
                    {LEGAL_AREAS.map((option) => (
                        <option key={option} value={option}>
                            {i18n._(LEGAL_AREA_LABEL[option])}
                        </option>
                    ))}
                </OptionSelect>
            </Field>
            {area === "ch" ? (
                <div className="grid gap-1.5">
                    <label className="text-body-sm flex min-h-9 items-center gap-3" htmlFor="s-eu-target">
                        <input
                            aria-describedby="s-eu-target-hint"
                            checked={euTarget}
                            className="accent-foreground size-4"
                            id="s-eu-target"
                            onChange={(event) => onEuTargetChange(event.target.checked)}
                            type="checkbox"
                        />
                        <Trans>Die Website wird Personen in der EU angeboten oder beobachtet ihr Verhalten</Trans>
                    </label>
                    <p className="text-body-sm text-muted-foreground" id="s-eu-target-hint">
                        <Trans>
                            Die DSGVO gilt nicht unmittelbar in der Schweiz. Nach den Angaben des Eidgenössischen Datenschutz- und Öffentlichkeitsbeauftragten kann sie
                            aber auch für ein Schweizer Unternehmen gelten, wenn es Personen in der EU Waren oder Dienstleistungen anbietet oder deren Verhalten
                            beobachtet, etwa durch die Analyse der Daten von Besuchern aus der EU. Nur wenn du das angibst, prüfen wir die Datenschutzerklärung
                            zusätzlich nach der DSGVO. Das ist deine Angabe und keine Beobachtung von uns, und sie wirkt erst, wenn die Prüfungen für die Schweiz aktiv
                            sind. Das ist keine Rechtsberatung.
                        </Trans>
                    </p>
                </div>
            ) : undefined}
        </SettingsPanel>
    );
};
