import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useAction, useMutation, useQuery } from "@lunora/react";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import { MAX_LOGIN_PATHS } from "../../../lunora/lib/site-login";
import type { LoginResult } from "../../../lunora/lib/site-login";
import { describedBy } from "~/components/app/described-by";
import { Field } from "~/components/app/field";
import { PlansLink } from "~/components/app/plan-gate";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import type { Shard } from "~/components/app/me-context";
import { errorMessage } from "~/lib/errors";
import { asSiteId } from "~/lib/ids";
import { loginPathsHint } from "~/lib/intl/messages";

/*
 * "Bereich mit Login": a test account's username and password for the site, so the check reads the pages behind a login. The form
 * takes the password and never shows it again: the screen gets the masked username, the login page, the listed paths and the last
 * result. The notice says what we do with it.
 */

const RESULT_LABEL: Record<LoginResult, ReturnType<typeof msg>> = {
    captcha: msg`Captcha gefunden`,
    "form-not-found": msg`Anmeldeformular nicht gefunden`,
    ok: msg`Anmeldung hat geklappt`,
    "success-check-failed": msg`Erfolgsprüfung nicht erfüllt`,
    "two-factor": msg`Zweiter Faktor gefragt`,
    unavailable: msg`Nicht geprüft`,
    "unsafe-form": msg`Formular sendet nicht sicher`,
    "wrong-credentials": msg`Anmeldung fehlgeschlagen`,
};

const Notice = (): ReactNode => (
    <p className="max-w-[65ch] text-body-sm">
        <Trans>
            Nimm ein Testkonto mit möglichst wenigen Rechten, nie ein Admin-Konto. Wir melden uns damit an, lesen nur die aufgelisteten Seiten und melden uns wieder ab. Geklickt wird nur auf der Login-Seite (einen Cookie-Banner lehnen wir ab, falls einer da ist), auf den Absende-Knopf des Login-Formulars und am Ende auf den Abmelde-Link. Das Passwort speichern wir verschlüsselt und zeigen es nie wieder an.
        </Trans>
    </p>
);

const SECTION_ID = "login-h";

const Section = ({ children }: { children: ReactNode }): ReactNode => (
    <Card aria-labelledby={SECTION_ID} role="region">
        <CardHeader>
            <CardTitle className="font-title text-title font-semibold" id={SECTION_ID}>
                <Trans>Bereich mit Login</Trans>
            </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">{children}</CardContent>
    </Card>
);

interface Props {
    canManage: boolean;
    shard: Shard;
    siteId: string;
}

/** The section of the site's settings. Hidden for a role that may not manage logins, and where the server cannot seal the details. */
export const SiteLogin = ({ canManage, shard, siteId }: Props): ReactNode => {
    const { i18n } = useLingui();
    const state = useQuery(api.site_logins.get, { siteId: asSiteId(siteId) }, { ...shard, onError: () => undefined });
    const { mutate: remove } = useMutation(api.site_logins.remove);
    const { call: test, pending: testing } = useAction(api.site_logins.test);
    const [failure, setFailure] = useState<string>();
    const [tested, setTested] = useState<LoginResult>();

    if (!canManage || state === undefined || !state.available) {
        return undefined;
    }

    if (!state.included) {
        return (
            <Section>
                <p className="max-w-[65ch] text-body-sm">
                    <Trans>Die Prüfung von Seiten hinter einem Login gibt es mit dem Plan Agency.</Trans>
                </p>
                <PlansLink />
            </Section>
        );
    }

    if (!state.verified) {
        return (
            <Section>
                <p className="max-w-[65ch] text-body-sm">
                    <Trans>Zugangsdaten gibt es erst, wenn du die Website bestätigt hast.</Trans>
                </p>
            </Section>
        );
    }

    const { login } = state;

    return (
        <Section>
            <Notice />
            <p className="max-w-[65ch] rounded-md border border-dashed border-foreground p-3 text-body-sm font-semibold empty:sr-only" role="status">
                {login === null || login.pausedAt === null ? undefined : <Trans>Die Anmeldung ist pausiert, weil sie zweimal hintereinander fehlgeschlagen ist. Speichere neue Zugangsdaten, damit sie wieder läuft.</Trans>}
            </p>
            {login ? (
                <div className="grid gap-3">
                    <dl className="grid gap-2 text-body-sm sm:grid-cols-[max-content_1fr] sm:gap-x-6">
                        <dt className="font-semibold">
                            <Trans>Anmeldeseite</Trans>
                        </dt>
                        <dd className="font-mono break-all">{login.loginUrl}</dd>
                        <dt className="font-semibold">
                            <Trans>Benutzername</Trans>
                        </dt>
                        <dd className="font-mono">{login.maskedUsername}</dd>
                        <dt className="font-semibold">
                            <Trans>Gelesene Seiten</Trans>
                        </dt>
                        <dd className="font-mono break-all">{login.paths.join(", ")}</dd>
                        <dt className="font-semibold">
                            <Trans>Letztes Ergebnis</Trans>
                        </dt>
                        <dd>{login.lastResult === null ? <Trans>Noch nicht geprüft</Trans> : i18n._(RESULT_LABEL[login.lastResult])}</dd>
                    </dl>
                    <div className="flex flex-wrap gap-3">
                        <Button
                            disabled={testing}
                            onClick={() => {
                                setFailure(undefined);
                                setTested(undefined);
                                void test({ siteId: asSiteId(siteId) }, shard)
                                    .then((answer) => {
                                        setTested(answer.result);
                                    })
                                    .catch((error: unknown) => {
                                        setFailure(errorMessage(error, i18n));
                                    });
                            }}
                            variant="outline"
                        >
                            <Trans>Login testen</Trans>
                        </Button>
                        <Button
                            onClick={() => {
                                setFailure(undefined);
                                void remove({ siteId: asSiteId(siteId) }, shard).catch((error: unknown) => {
                                    setFailure(errorMessage(error, i18n));
                                });
                            }}
                            variant="outline"
                        >
                            <Trans>Zugangsdaten entfernen</Trans>
                        </Button>
                    </div>
                    <p aria-live="polite" className="text-body-sm font-semibold empty:sr-only">
                        {tested === undefined ? undefined : i18n._(RESULT_LABEL[tested])}
                    </p>
                    {failure ? (
                        <p className="font-semibold text-destructive" role="alert">
                            {failure}
                        </p>
                    ) : undefined}
                </div>
            ) : undefined}
            <LoginForm hasLogin={login !== null} shard={shard} siteId={siteId} />
        </Section>
    );
};

const LoginForm = ({ hasLogin, shard, siteId }: { hasLogin: boolean; shard: Shard; siteId: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const { call: save, pending } = useAction(api.site_logins.set);
    const [loginUrl, setLoginUrl] = useState("");
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [paths, setPaths] = useState("");
    const [kind, setKind] = useState<"selector" | "url-prefix">("url-prefix");
    const [value, setValue] = useState("");
    const [usernameSelector, setUsernameSelector] = useState("");
    const [passwordSelector, setPasswordSelector] = useState("");
    const [submitSelector, setSubmitSelector] = useState("");
    const [failure, setFailure] = useState<string>();
    const [saved, setSaved] = useState(false);
    const [assured, setAssured] = useState(false);

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);
        setSaved(false);

        try {
            await save(
                {
                    assuranceGiven: assured,
                    loginUrl: loginUrl.trim(),
                    password,
                    ...(passwordSelector.trim() === "" ? {} : { passwordSelector: passwordSelector.trim() }),
                    paths: paths
                        .split("\n")
                        .map((line) => line.trim())
                        .filter((line) => line !== ""),
                    siteId: asSiteId(siteId),
                    ...(submitSelector.trim() === "" ? {} : { submitSelector: submitSelector.trim() }),
                    successCheck: { kind, value: value.trim() },
                    username: username.trim(),
                    ...(usernameSelector.trim() === "" ? {} : { usernameSelector: usernameSelector.trim() }),
                },
                shard,
            );
            // The password leaves the form with the save: it is never kept on the screen.
            setPassword("");
            // The assurance is given for these details: new details need it again.
            setAssured(false);
            setSaved(true);
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <form className="grid gap-4" noValidate onSubmit={(event) => void submit(event)}>
            <h3 className="font-title text-title font-semibold">{hasLogin ? <Trans>Zugangsdaten ersetzen</Trans> : <Trans>Zugangsdaten eintragen</Trans>}</h3>
            <Field hint={t`Die Seite mit dem Anmeldeformular, auf dieser Website, mit https.`} id="login-url" label={t`Anmeldeseite`}>
                <Input aria-describedby={describedBy("login-url", { hint: true })} autoCapitalize="none" autoComplete="off" id="login-url" inputMode="url" onChange={(event) => setLoginUrl(event.target.value)} placeholder="https://" required spellCheck={false} value={loginUrl} />
            </Field>
            <Field id="login-username" label={t`Benutzername des Testkontos`}>
                <Input autoCapitalize="none" autoComplete="off" id="login-username" onChange={(event) => setUsername(event.target.value)} required spellCheck={false} value={username} />
            </Field>
            <Field hint={t`Wird verschlüsselt gespeichert und nie wieder angezeigt.`} id="login-password" label={t`Passwort des Testkontos`}>
                <Input aria-describedby={describedBy("login-password", { hint: true })} autoComplete="new-password" id="login-password" onChange={(event) => setPassword(event.target.value)} required spellCheck={false} type="password" value={password} />
            </Field>
            <Field hint={loginPathsHint(i18n, MAX_LOGIN_PATHS)} id="login-paths" label={t`Seiten hinter dem Login`}>
                {/* react-doctor-disable-next-line react-doctor/no-placeholder-only-field -- the wrapping Field renders the visible label bound to this id; the placeholder only shows an example */}
                <textarea
                    aria-describedby={describedBy("login-paths", { hint: true })}
                    autoCapitalize="none"
                    autoComplete="off"
                    className="min-h-24 w-full rounded-md border border-input bg-card px-4 py-2 font-mono text-base"
                    id="login-paths"
                    onChange={(event) => setPaths(event.target.value)}
                    placeholder={"/konto\n/konto/bestellungen"}
                    required
                    spellCheck={false}
                    value={paths}
                />
            </Field>
            <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
                <Field id="login-success-kind" label={t`Woran sehen wir, dass es geklappt hat?`}>
                    <OptionSelect id="login-success-kind" onValueChange={setKind} value={kind}>
                        <option value="url-prefix">{t`Adresse beginnt mit`}</option>
                        <option value="selector">{t`Element ist da (CSS-Selektor)`}</option>
                    </OptionSelect>
                </Field>
                <Field id="login-success" label={kind === "url-prefix" ? t`Pfad nach der Anmeldung` : t`Selektor nach der Anmeldung`}>
                    <Input autoCapitalize="none" autoComplete="off" id="login-success" onChange={(event) => setValue(event.target.value)} placeholder={kind === "url-prefix" ? "/konto" : "#abmelden"} required spellCheck={false} value={value} />
                </Field>
            </div>
            <details className="grid gap-4">
                <summary className="cursor-pointer text-body-sm font-semibold">
                    <Trans>Felder angeben, wenn wir das Formular nicht finden</Trans>
                </summary>
                <div className="mt-4 grid gap-4">
                    <Field id="login-username-selector" label={t`CSS-Selektor des Benutzernamens`}>
                        <Input autoCapitalize="none" autoComplete="off" id="login-username-selector" onChange={(event) => setUsernameSelector(event.target.value)} spellCheck={false} value={usernameSelector} />
                    </Field>
                    <Field id="login-password-selector" label={t`CSS-Selektor des Passworts`}>
                        <Input autoCapitalize="none" autoComplete="off" id="login-password-selector" onChange={(event) => setPasswordSelector(event.target.value)} spellCheck={false} value={passwordSelector} />
                    </Field>
                    <Field id="login-submit-selector" label={t`CSS-Selektor der Schaltfläche zum Anmelden`}>
                        <Input autoCapitalize="none" autoComplete="off" id="login-submit-selector" onChange={(event) => setSubmitSelector(event.target.value)} spellCheck={false} value={submitSelector} />
                    </Field>
                </div>
            </details>
            <label className="text-body-sm flex items-start gap-3" htmlFor="login-assurance">
                <input checked={assured} className="accent-foreground mt-1 size-4 shrink-0" id="login-assurance" onChange={(event) => setAssured(event.target.checked)} required type="checkbox" />
                <span>
                    <Trans>
                        Der Betreiber dieser Website hat dem Login durch Lanthari zugestimmt. Das Konto ist ein eigens für die Prüfung angelegtes Testkonto ohne Zugriff auf Daten, die Lanthari nicht lesen darf.
                    </Trans>
                </span>
            </label>
            {failure ? (
                <p className="font-semibold text-destructive" role="alert">
                    {failure}
                </p>
            ) : undefined}
            <p aria-live="polite" className="text-body-sm empty:sr-only">
                {saved ? <Trans>Gespeichert. Die nächste Prüfung meldet sich damit an.</Trans> : undefined}
            </p>
            <div>
                <Button disabled={pending || !assured || loginUrl.trim() === "" || username.trim() === "" || password === "" || paths.trim() === "" || value.trim() === ""} type="submit">
                    <Trans>Speichern</Trans>
                </Button>
            </div>
        </form>
    );
};
