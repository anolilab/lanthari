import { Trans, useLingui } from "@lingui/react/macro";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { authClient } from "~/auth-client";
import { ConnectedPrograms } from "~/components/app/connected-programs";
import { PageHead } from "~/components/app/page-head";
import { describedBy } from "~/components/app/described-by";
import { Field } from "~/components/app/field";
import { LocaleSwitch } from "~/components/app/locale-switch";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";

export const Route = createFileRoute("/_app/settings/account")({
    component: AccountPage,
});

type State = { kind: "error"; lastOwner: boolean } | { kind: "idle" } | { kind: "sending" } | { kind: "sent" };

/** The person's own account: name, password, language, connected programs, and deleting it (confirmed by mail). */
function AccountPage(): ReactNode {
    const { t } = useLingui();
    const { data: session } = authClient.useSession();
    const [state, setState] = useState<State>({ kind: "idle" });

    const requestDeletion = async (): Promise<void> => {
        setState({ kind: "sending" });

        const { error } = await authClient.deleteUser({ callbackURL: "/auth/sign-in" });

        setState(error ? { kind: "error", lastOwner: error.code === "LAST_OWNER" } : { kind: "sent" });
    };

    return (
        <>
            <PageHead subtitle={session?.user.email} title={t`Konto`} />
            <div className="mb-6 grid max-w-[40rem] gap-6">
                {/* Keyed on the saved name: the field is a draft, and a name changed elsewhere resets it. */}
                {session ? <Profile key={session.user.name} name={session.user.name} /> : undefined}
                <Password />
                <Language />
                <ConnectedPrograms />
            </div>
            <Card aria-labelledby="delete-h" className="max-w-[40rem]" role="region">
                <CardHeader>
                    <CardTitle className="font-title text-title font-semibold" id="delete-h">
                        <Trans>Konto löschen</Trans>
                    </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4">
                    <p className="max-w-[65ch] text-body-sm text-muted-foreground">
                        <Trans>
                            Dein Konto, deine Mitgliedschaften und deine Sitzungen werden gelöscht. Die Organisationen bleiben bestehen, mit den
                            anderen Mitgliedern. Bist du die einzige Inhaberin oder der einzige Inhaber einer Organisation, übertrage sie vorher oder
                            lösche sie.
                        </Trans>
                    </p>
                    {state.kind === "sent" ? (
                        <p aria-live="polite" className="text-body-sm font-semibold">
                            <Trans>Wir haben dir eine Mail geschickt. Der Link darin löscht das Konto endgültig.</Trans>
                        </p>
                    ) : (
                        <div>
                            <Button
                                disabled={state.kind === "sending"}
                                onClick={() => {
                                    void requestDeletion();
                                }}
                                variant="destructive"
                            >
                                <Trans>Löschen per Mail bestätigen</Trans>
                            </Button>
                        </div>
                    )}
                    {state.kind === "error" ? (
                        <p aria-live="polite" className="text-body-sm" role="alert">
                            {state.lastOwner ? (
                                <Trans>Du bist die einzige Inhaberin oder der einzige Inhaber einer Organisation. Übertrage sie oder lösche sie zuerst.</Trans>
                            ) : (
                                <Trans>Das hat nicht geklappt. Versuche es noch einmal.</Trans>
                            )}
                        </p>
                    ) : undefined}
                </CardContent>
            </Card>
        </>
    );
}

const Section = ({ children, id, title }: { children: ReactNode; id: string; title: string }): ReactNode => (
    <Card aria-labelledby={id} role="region">
        <CardHeader>
            <CardTitle className="font-title text-title font-semibold" id={id}>
                {title}
            </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">{children}</CardContent>
    </Card>
);

/** The name others see in the team and the activity feed. */
const Profile = ({ name }: { name: string }): ReactNode => {
    const { t } = useLingui();
    // react-doctor-disable-next-line react-doctor/no-derived-useState -- the input is an editable draft seeded once from the saved name
    const [value, setValue] = useState(name);
    const [state, setState] = useState<"error" | "idle" | "saved" | "saving">("idle");

    const save = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setState("saving");

        const { error } = await authClient.updateUser({ name: value.trim() });

        setState(error ? "error" : "saved");
    };

    return (
        <Section id="profile-h" title={t`Name`}>
            <form className="grid gap-4" onSubmit={(event) => void save(event)}>
                <Field hint={t`So sehen dich die anderen im Team und in der Aktivität.`} id="name" label={t`Dein Name`}>
                    <Input aria-describedby="name-hint" autoComplete="name" id="name" maxLength={80} onChange={(event) => setValue(event.target.value)} required value={value} />
                </Field>
                <div className="flex flex-wrap items-center gap-3">
                    <Button disabled={state === "saving" || value.trim() === "" || value.trim() === name} type="submit" variant="outline">
                        <Trans>Name speichern</Trans>
                    </Button>
                    <span aria-live="polite" className="text-body-sm text-muted-foreground">
                        {state === "saved" ? t`Gespeichert.` : state === "error" ? t`Das hat nicht geklappt. Versuche es noch einmal.` : ""}
                    </span>
                </div>
            </form>
        </Section>
    );
};

/** A new password, with the current one; other devices are signed out with it. */
const Password = (): ReactNode => {
    const { t } = useLingui();
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [state, setState] = useState<"idle" | "saved" | "saving" | "short" | "wrong">("idle");
    const error = state === "short" ? t`Das neue Passwort braucht mindestens 8 Zeichen.` : state === "wrong" ? t`Das aktuelle Passwort stimmt nicht.` : undefined;

    const save = async (event: FormEvent): Promise<void> => {
        event.preventDefault();

        if (next.length < 8) {
            setState("short");

            return;
        }

        setState("saving");

        const result = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });

        if (result.error) {
            setState("wrong");

            return;
        }

        setCurrent("");
        setNext("");
        setState("saved");
    };

    return (
        <Section id="password-h" title={t`Passwort`}>
            <form className="grid gap-4" noValidate onSubmit={(event) => void save(event)}>
                <Field id="current-password" label={t`Aktuelles Passwort`}>
                    <Input autoComplete="current-password" id="current-password" onChange={(event) => setCurrent(event.target.value)} required type="password" value={current} />
                </Field>
                <Field error={error} hint={t`Mindestens 8 Zeichen. Auf anderen Geräten wirst du danach abgemeldet.`} id="new-password" label={t`Neues Passwort`}>
                    <Input
                        aria-describedby={describedBy("new-password", { error, hint: true })}
                        aria-invalid={error ? true : undefined}
                        autoComplete="new-password"
                        id="new-password"
                        onChange={(event) => setNext(event.target.value)}
                        required
                        type="password"
                        value={next}
                    />
                </Field>
                <div className="flex flex-wrap items-center gap-3">
                    <Button disabled={state === "saving" || current === "" || next === ""} type="submit" variant="outline">
                        <Trans>Passwort ändern</Trans>
                    </Button>
                    <span aria-live="polite" className="text-body-sm text-muted-foreground">
                        {state === "saved" ? t`Geändert. Andere Geräte sind abgemeldet.` : ""}
                    </span>
                </div>
            </form>
        </Section>
    );
};

/** The language of the app; mails follow the language each one is sent in. */
const Language = (): ReactNode => {
    const { t } = useLingui();

    return (
        <Section id="language-h" title={t`Sprache`}>
            <p className="text-body-sm text-muted-foreground">
                <Trans>Die Sprache der App in diesem Browser. Mails und Berichte zu einer Website folgen der Sprache, die bei der Website eingestellt ist.</Trans>
            </p>
            <LocaleSwitch className="w-fit" />
        </Section>
    );
};
