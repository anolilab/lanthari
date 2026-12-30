import { type ChangeEvent, type ReactNode, useId, useState } from "react";

import { AUTHORITIES, FEDERAL_AUTHORITY, lookupAuthority } from "~/content/supervisory-authorities";

const cardClass = "border-line rounded-md border p-4";
const linkClass = "text-link underline underline-offset-[0.2em] [overflow-wrap:anywhere]";

/** Search a German postal code or a city and show the matching supervisory authority, or pick a state directly. */
export const AuthorityLookup = (): ReactNode => {
    const inputId = useId();
    const selectId = useId();
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState("");

    const lookup = lookupAuthority(query);
    const chosen = AUTHORITIES.find((authority) => authority.id === selected);
    const shown = chosen === undefined ? lookup.authorities : [chosen];
    const statusMessage =
        (query.trim() !== "" && lookup.input === "none") || (lookup.input === "plz" && lookup.authorities.length === 0)
            ? "Keine Zuordnung gefunden. Gib eine fünfstellige Postleitzahl ein, eine der hinterlegten Städte oder wähle das Bundesland."
            : lookup.input === "plz" && lookup.authorities.length > 1
              ? "Diese Postleitzahl kann in mehreren Bundesländern liegen. Prüfe den Ort und wähle das zuständige Land."
              : undefined;

    return (
        <div className="grid gap-4">
            <div className="grid gap-3 min-[700px]:grid-cols-2">
                <p className="grid gap-1">
                    <label className="font-semibold" htmlFor={inputId}>
                        Postleitzahl oder Ort
                    </label>
                    <input
                        autoComplete="postal-code"
                        className="border-line rounded-md border px-3 py-2"
                        id={inputId}
                        inputMode="text"
                        onChange={(event: ChangeEvent<HTMLInputElement>) => {
                            setQuery(event.target.value);
                            setSelected("");
                        }}
                        placeholder="z. B. 10115 oder Köln"
                        type="search"
                        value={query}
                    />
                </p>
                <p className="grid gap-1">
                    <label className="font-semibold" htmlFor={selectId}>
                        Oder Bundesland wählen
                    </label>
                    <select
                        className="border-line rounded-md border px-3 py-2"
                        id={selectId}
                        onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                            setSelected(event.target.value);
                            setQuery("");
                        }}
                        value={selected}
                    >
                        <option value="">Bitte wählen</option>
                        {AUTHORITIES.map((authority) => (
                            <option key={authority.id} value={authority.id}>
                                {authority.state}
                            </option>
                        ))}
                    </select>
                </p>
            </div>
            <p className={statusMessage === undefined ? "sr-only" : "text-body-sm text-muted-foreground"} role="status">
                {statusMessage}
            </p>
            {shown.length > 0 ? (
                <ul className="grid gap-3">
                    {shown.map((authority) => (
                        <li className={cardClass} key={authority.id}>
                            <p className="font-semibold">{authority.name}</p>
                            <p className="text-body-sm text-muted-foreground">{authority.state}</p>
                            <a className={linkClass} href={authority.website} rel="noopener noreferrer" target="_blank">
                                {authority.website.replace(/^https?:\/\//u, "").replace(/\/$/u, "")}
                            </a>
                        </li>
                    ))}
                </ul>
            ) : undefined}
            <div className={cardClass}>
                <p className="font-semibold">Für Bundesbehörden und bestimmte Unternehmen</p>
                <p>{FEDERAL_AUTHORITY.name}</p>
                <a className={linkClass} href={FEDERAL_AUTHORITY.website} rel="noopener noreferrer" target="_blank">
                    {FEDERAL_AUTHORITY.website.replace(/^https?:\/\//u, "").replace(/\/$/u, "")}
                </a>
            </div>
            <p className="text-body-sm text-muted-foreground">
                Die Zuordnung nach Postleitzahl oder Ort ist eine Orientierung und keine amtliche Auskunft. Ob eine Aufsicht zuständig ist, hängt vom verantwortlichen Träger und seinem
                Tätigkeitsbereich ab. Prüfe die Angaben auf der verlinkten Seite der Behörde.
            </p>
        </div>
    );
};
