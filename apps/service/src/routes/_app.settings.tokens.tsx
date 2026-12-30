import { Trans, useLingui } from "@lingui/react/macro";
import { useAction, useQuery } from "@lunora/react";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { endpointOf } from "~/components/agents/agent-content";
import { useMe } from "~/components/app/me-context";
import { PlanGate } from "~/components/app/plan-gate";
import { SettingsHead } from "~/components/app/settings-tabs";
import { GuideList } from "~/components/integrations/guide-list";
import { assistantGuides } from "~/components/integrations/integrations-content";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { OptionSelect } from "~/components/ui/option-select";
import { useAgentAccess } from "~/hooks/use-agent-access";
import { usePostHog } from "~/hooks/use-posthog";
import { actionsRecipe, curlRecipe } from "~/lib/api-recipes";
import { toBlogLocale } from "~/lib/blog/posts";
import { errorMessage } from "~/lib/errors";
import { integrationsPath } from "~/lib/integrations/entries";
import { api } from "../../lunora/_generated/api";
import { can } from "../../lunora/lib/permissions";
import type { ApiKeyRow } from "../../lunora/api-keys";
import type { TokenRow } from "../../lunora/tokens";

export const Route = createFileRoute("/_app/settings/tokens")({
    component: TokensPage,
});

const subscribeNever = (): (() => void) => () => undefined;

/** The page's origin: empty on the server and during hydration, the real one in the browser. */
const useOrigin = (): string => useSyncExternalStore(subscribeNever, () => globalThis.location.origin, () => "");

/**
 * Personal tokens for the MCP server: what a coding agent without a browser sign-in (a CI job, a headless agent) uses to
 * read this organisation's findings, and with write access to mark them and start a check. Owners and admins only.
 */
function TokensPage(): ReactNode {
    const { i18n, t } = useLingui();
    const { organizationId, orgRole } = useMe();
    const shard = { shardKey: organizationId };
    const { call: listTokens } = useAction(api.tokens.list);
    const { call: createToken } = useAction(api.tokens.create);
    const { capture } = usePostHog();
    const { call: revokeToken } = useAction(api.tokens.revoke);
    const [tokens, setTokens] = useState<TokenRow[] | undefined>(undefined);
    const [state, setState] = useState<"error" | "ready">("ready");
    // The list and revoking work whatever the flag says, so a token can always be ended; only a new one needs the server on.
    const { enabled: isServerOn, origin: serverOrigin } = useAgentAccess();
    const [created, setCreated] = useState<string | undefined>(undefined);
    const [name, setName] = useState("");
    const [write, setWrite] = useState(false);
    const [days, setDays] = useState<30 | 90 | 365>(90);
    const nameId = useId();
    const writeId = useId();
    const daysId = useId();
    const allowed = can(orgRole, "mcp.tokens");
    const seesAll = can(orgRole, "mcp.tokens.all");

    const reload = useCallback(async (): Promise<void> => {
        try {
            setTokens(await listTokens({}, { shardKey: organizationId }));
            setState("ready");
        } catch {
            setState("error");
        }
    }, [listTokens, organizationId]);

    useEffect(() => {
        if (allowed) {
            // react-doctor-disable-next-line react-hooks-js/set-state-in-effect -- loads the token list from the server once access is allowed
            void reload();
        }
    }, [allowed, reload]);

    const submit = async (): Promise<void> => {
        try {
            const result = await createToken({ days, name: name.trim(), write }, shard);

            setCreated(result.key);
            capture("credential_created", { kind: "token" });
            setName("");
            await reload();
        } catch {
            setState("error");
        }
    };

    const day = (at: number | null): string => (at === null ? "–" : i18n.date(new Date(at), { dateStyle: "medium" }));

    return (
        <>
            <SettingsHead subtitle={t`Für Programme, die ohne Anmeldung im Browser auf diese Organisation zugreifen`} />
            <div className="mb-6 grid gap-10">
                <section aria-labelledby="mcp-h" className="grid gap-4">
                    <div className="grid gap-1">
                        <h2 className="font-title text-title font-semibold" id="mcp-h">
                            <Trans>Zugänge für Programme</Trans>
                        </h2>
                        <p className="max-w-[65ch] text-body-sm text-muted-foreground">
                            <Trans>
                                Damit liest ein Programm, etwa ein Coding-Agent, die Beobachtungen und die Anleitungen zum Beheben, und setzt mit Schreibrecht ihren
                                Status. Ein Zugang gilt für diese Organisation und läuft ab.
                            </Trans>
                        </p>
                    </div>
                    {allowed ? undefined : (
                        <p className="text-body-sm">
                            <Trans>Dafür brauchst du die Rolle Admin oder Inhaber.</Trans>
                        </p>
                    )}
                    {allowed && !isServerOn ? (
                        <p className="text-body-sm">
                            <Trans>Der MCP-Server ist hier nicht eingeschaltet.</Trans>
                        </p>
                    ) : undefined}
                    {allowed ? (
                        // The accesses that exist take the width, the form for another sits beside them; in a narrow column the form comes first.
                        <div className="grid items-start gap-6 @min-[56rem]:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
                            {isServerOn ? (
                                <Card aria-labelledby="create-h" className="@min-[56rem]:col-start-2 @min-[56rem]:row-start-1" role="region">
                                    <CardHeader>
                                        <CardTitle className="font-title text-title font-semibold" id="create-h">
                                            <Trans>Neuer Zugang</Trans>
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent>
                                        <form
                                            className="grid gap-4"
                                            onSubmit={(event) => {
                                                event.preventDefault();
                                                void submit();
                                            }}
                                        >
                                            <div className="grid gap-1.5">
                                                <Label htmlFor={nameId}>
                                                    <Trans>Name</Trans>
                                                </Label>
                                                <Input id={nameId} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder={t`z. B. CI im Kundenprojekt`} required value={name} />
                                            </div>
                                            <div className="grid gap-1.5">
                                                <Label htmlFor={daysId}>
                                                    <Trans>Gültig für</Trans>
                                                </Label>
                                                <OptionSelect id={daysId} onValueChange={(next) => setDays(Number(next) as 30 | 90 | 365)} value={String(days)}>
                                                    <option value="30">{t`30 Tage`}</option>
                                                    <option value="90">{t`90 Tage`}</option>
                                                    <option value="365">{t`365 Tage`}</option>
                                                </OptionSelect>
                                            </div>
                                            <label className="flex items-center gap-2 text-body-sm" htmlFor={writeId}>
                                                <input checked={write} id={writeId} onChange={(event) => setWrite(event.target.checked)} type="checkbox" />
                                                <Trans>Schreibrecht: Beobachtungen markieren und Prüfungen starten</Trans>
                                            </label>
                                            <div>
                                                <Button disabled={name.trim() === ""} type="submit">
                                                    <Trans>Zugang erstellen</Trans>
                                                </Button>
                                            </div>
                                        </form>
                                        <div aria-live="polite" className="mt-4 grid gap-2 rounded-md border border-dashed p-3 empty:sr-only">
                                            {created ? (
                                                <>
                                                    <p className="text-body-sm font-semibold">
                                                        <Trans>Kopiere den Zugang jetzt. Er wird nur dieses eine Mal angezeigt.</Trans>
                                                    </p>
                                                    <code className="overflow-x-auto rounded-sm bg-tint p-2 font-mono text-caption break-all">{created}</code>
                                                </>
                                            ) : undefined}
                                        </div>
                                    </CardContent>
                                </Card>
                            ) : undefined}
                            <section aria-labelledby="list-h" className="grid gap-3 @min-[56rem]:col-start-1 @min-[56rem]:row-start-1">
                                <h3 className="font-semibold" id="list-h">
                                    {seesAll ? <Trans>Zugänge in dieser Organisation</Trans> : <Trans>Deine Zugänge</Trans>}
                                </h3>
                                {tokens?.length === 0 ? (
                                    <p className="rounded-md border border-dashed p-6 text-body-sm text-muted-foreground">
                                        <Trans>Noch keine.</Trans>
                                    </p>
                                ) : (
                                    <ul className="divide-y rounded-md border">
                                        {tokens?.map((token) => (
                                            <li className="flex flex-wrap items-center justify-between gap-3 p-3" key={token.id}>
                                                <div className="min-w-0">
                                                    <p className="font-semibold">{token.name}</p>
                                                    {token.mine ? undefined : (
                                                        <p className="text-caption text-muted-foreground">
                                                            <Trans>Erstellt von {token.ownerName}</Trans>
                                                        </p>
                                                    )}
                                                    <p className="text-caption text-muted-foreground">
                                                        {token.write ? t`Lesen und Schreiben` : t`Nur lesen`} · <Trans>läuft ab am {day(token.expiresAt)}</Trans>
                                                        {token.start ? ` · ${token.start}…` : ""}
                                                    </p>
                                                </div>
                                                <Button
                                                    onClick={() => {
                                                        void (async () => {
                                                            await revokeToken({ id: token.id }, shard);
                                                            await reload();
                                                        })();
                                                    }}
                                                    size="sm"
                                                    variant="outline"
                                                >
                                                    <Trans>Widerrufen</Trans>
                                                </Button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>
                        </div>
                    ) : undefined}
                    {state === "error" ? (
                        <p className="text-body-sm" role="alert">
                            <Trans>Das hat nicht geklappt. Versuche es noch einmal.</Trans>
                        </p>
                    ) : undefined}
                    {isServerOn ? <ConnectAssistant origin={serverOrigin} /> : undefined}
                </section>
                {can(orgRole, "api.keys") ? <ApiKeys organizationId={organizationId} /> : undefined}
            </div>
        </>
    );
}

/**
 * The organisation's API keys: what a pipeline or a script uses to start a check and read its result (`/api/v1`). They belong to the
 * organisation, not to the person who made them, and need nothing of the MCP server. Owners and admins; shown once, revoked at once.
 */
const ApiKeys = ({ organizationId }: { organizationId: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const shard = useMemo(() => ({ shardKey: organizationId }), [organizationId]);
    const plan = useQuery(api.api_access.access, {}, shard);
    const { call: listKeys } = useAction(api.api_keys.list);
    const { call: createKey } = useAction(api.api_keys.create);
    const { capture } = usePostHog();
    const { call: revokeKey } = useAction(api.api_keys.revoke);
    const [keys, setKeys] = useState<ApiKeyRow[] | undefined>(undefined);
    const [created, setCreated] = useState<string | undefined>(undefined);
    const [failure, setFailure] = useState<string | undefined>(undefined);
    const [name, setName] = useState("");
    const [scope, setScope] = useState<"read" | "run">("run");
    const [days, setDays] = useState<0 | 90 | 365>(0);
    const origin = useOrigin();
    const nameId = useId();
    const scopeId = useId();
    const daysId = useId();

    const reload = useCallback(async (): Promise<void> => {
        try {
            setKeys(await listKeys({}, shard));
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    }, [i18n, listKeys, shard]);

    useEffect(() => {
        // react-doctor-disable-next-line react-hooks-js/set-state-in-effect -- loads the API keys from the server on mount
        void reload();
    }, [reload]);

    const submit = async (): Promise<void> => {
        setFailure(undefined);

        try {
            setCreated((await createKey({ days, name: name.trim(), scope }, shard)).key);
            capture("credential_created", { kind: "api_key" });
            setName("");
            await reload();
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    const day = (at: number | null): string => (at === null ? "–" : i18n.date(new Date(at), { dateStyle: "medium" }));

    return (
        <section aria-labelledby="api-h" className="grid gap-4 border-t pt-8">
            <div className="grid gap-1">
                <h2 className="font-title text-title font-semibold" id="api-h">
                    <Trans>API-Schlüssel</Trans>
                </h2>
                <p className="max-w-[65ch] text-body-sm text-muted-foreground">
                    <Trans>
                        Damit startet eine Pipeline nach einem Deployment eine Prüfung und liest das Ergebnis, ohne Anmeldung. Ein Schlüssel gehört der Organisation,
                        nicht der Person, die ihn erstellt hat. Wir speichern den Schlüssel als Hash, dazu seine ersten Zeichen, damit du ihn in der Liste wiedererkennst.
                    </Trans>
                </p>
            </div>
            <div className="grid items-start gap-6 @min-[56rem]:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
                <div className="@min-[56rem]:col-start-2 @min-[56rem]:row-start-1">
                    {plan?.allowed === false ? (
                        <PlanGate id="key-plan-h" title={<Trans>Mit Pro oder Agency</Trans>}>
                            <Trans>Die API und ihre Schlüssel gibt es ab dem Plan Pro. Schlüssel, die es schon gibt, bleiben erhalten und gelten wieder, sobald die Organisation Pro oder Agency hat.</Trans>
                        </PlanGate>
                    ) : (
                        <Card aria-labelledby="key-create-h" role="region">
                            <CardHeader>
                                <CardTitle className="font-title text-title font-semibold" id="key-create-h">
                                    <Trans>Neuer Schlüssel</Trans>
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <form
                                    className="grid gap-4"
                                    onSubmit={(event) => {
                                        event.preventDefault();
                                        void submit();
                                    }}
                                >
                                    <div className="grid gap-1.5">
                                        <Label htmlFor={nameId}>
                                            <Trans>Name</Trans>
                                        </Label>
                                        <Input id={nameId} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder={t`z. B. Deploy-Pipeline`} required value={name} />
                                    </div>
                                    <div className="grid gap-1.5">
                                        <Label htmlFor={scopeId}>
                                            <Trans>Darf</Trans>
                                        </Label>
                                        <OptionSelect id={scopeId} onValueChange={setScope} value={scope}>
                                            <option value="run">{t`Lesen und Prüfungen starten`}</option>
                                            <option value="read">{t`Nur lesen`}</option>
                                        </OptionSelect>
                                    </div>
                                    <div className="grid gap-1.5">
                                        <Label htmlFor={daysId}>
                                            <Trans>Gültig für</Trans>
                                        </Label>
                                        <OptionSelect id={daysId} onValueChange={(next) => setDays(Number(next) as 0 | 90 | 365)} value={String(days)}>
                                            <option value="0">{t`Ohne Ablauf`}</option>
                                            <option value="90">{t`90 Tage`}</option>
                                            <option value="365">{t`365 Tage`}</option>
                                        </OptionSelect>
                                    </div>
                                    <div>
                                        <Button disabled={name.trim() === ""} type="submit">
                                            <Trans>Schlüssel erstellen</Trans>
                                        </Button>
                                    </div>
                                </form>
                                <div aria-live="polite" className="mt-4 grid gap-2 rounded-md border border-dashed p-3 empty:sr-only">
                                    {created ? (
                                        <>
                                            <p className="text-body-sm font-semibold">
                                                <Trans>Kopiere den Schlüssel jetzt. Er wird nur dieses eine Mal angezeigt.</Trans>
                                            </p>
                                            <code className="overflow-x-auto rounded-sm bg-tint p-2 font-mono text-caption break-all">{created}</code>
                                        </>
                                    ) : undefined}
                                </div>
                            </CardContent>
                        </Card>
                    )}
                </div>
                <div className="grid content-start gap-3 @min-[56rem]:col-start-1 @min-[56rem]:row-start-1">
                    {failure ? (
                        <p className="text-body-sm text-destructive" role="alert">
                            {failure}
                        </p>
                    ) : undefined}
                    {keys?.length === 0 ? (
                        <p className="rounded-md border border-dashed p-6 text-body-sm text-muted-foreground">
                            <Trans>Noch keine Schlüssel.</Trans>
                        </p>
                    ) : (
                        <ul className="divide-y rounded-md border">
                            {keys?.map((key) => (
                                <li className="flex flex-wrap items-center justify-between gap-3 p-3" key={key.id}>
                                    <div className="min-w-0">
                                        <p className="font-semibold">{key.name}</p>
                                        <p className="text-caption text-muted-foreground">
                                            {key.scope === "run" ? t`Lesen und Prüfungen starten` : t`Nur lesen`}
                                            {key.start ? ` · ${key.start}…` : ""}
                                            {key.expiresAt === null ? "" : ` · ${t`läuft ab am`} ${day(key.expiresAt)}`}
                                        </p>
                                        <p className="text-caption text-muted-foreground">
                                            <Trans>Zuletzt benutzt: {day(key.lastUsedAt)}</Trans>
                                        </p>
                                    </div>
                                    <Button
                                        onClick={() => {
                                            void (async () => {
                                                await revokeKey({ id: key.id }, shard);
                                                await reload();
                                            })();
                                        }}
                                        size="sm"
                                        variant="outline"
                                    >
                                        <Trans>Widerrufen</Trans>
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </div>
            <details className="max-w-[65ch] rounded-md border p-4 text-body-sm">
                <summary className="cursor-pointer font-semibold">
                    <Trans>So rufst du die Schnittstelle auf</Trans>
                </summary>
                <div className="mt-3 grid gap-3">
                    <p>
                        <Trans>
                            Der Schlüssel steht im Header Authorization: Bearer. Lege ihn im Geheimnis-Speicher deiner Pipeline ab, nie im Code. Die Beschreibung aller
                            Routen steht unter <a className="underline" href="/api/v1/openapi.json">/api/v1/openapi.json</a>.
                        </Trans>
                    </p>
                    <p>
                        <Trans>Alarme an einen eigenen Webhook (Einstellungen → Benachrichtigungen) sind signiert: im Header X-Lanthari-Signature steht „t=…,v1=…“, ein HMAC-SHA256 über „t.Body“ mit dem Geheimnis des Kanals. Wie man sie prüft, steht in docs/alert-channels.md.</Trans>
                    </p>
                    <p className="font-semibold">
                        <Trans>Mit curl:</Trans>
                    </p>
                    <pre className="rounded-sm bg-tint p-3 font-mono text-caption whitespace-pre-wrap [overflow-wrap:anywhere]">
                        <code translate="no">{curlRecipe(origin)}</code>
                    </pre>
                    <p className="font-semibold">
                        <Trans>Mit GitHub Actions: Prüfung nach dem Deployment starten, abwarten und den Job fehlschlagen lassen, wenn eine neue Beobachtung mit hohem Gewicht auftaucht:</Trans>
                    </p>
                    <pre className="rounded-sm bg-tint p-3 font-mono text-caption whitespace-pre-wrap [overflow-wrap:anywhere]">
                        <code translate="no">{actionsRecipe(origin)}</code>
                    </pre>
                </div>
            </details>
        </section>
    );
};

/**
 * Connecting an assistant that signs in in the browser: it needs no token, only the server's address. The guides are the ones of the public
 * integrations page. Collapsed, since most people here come for a token.
 */
const ConnectAssistant = ({ origin }: { origin: string }): ReactNode => {
    const { i18n } = useLingui();
    const page = integrationsPath(toBlogLocale(i18n.locale));

    return (
        <details className="max-w-[65ch] rounded-md border p-4 text-body-sm">
            <summary className="cursor-pointer font-semibold">
                <Trans>Einen KI-Assistenten mit Anmeldung im Browser verbinden</Trans>
            </summary>
            <div className="mt-3 grid gap-3">
                <p>
                    <Trans>
                        Programme, die sich im Browser anmelden können, brauchen keinen Zugang. Beim ersten Verbinden meldest du dich an, wählst die
                        Organisation und stimmst zu. Der Anbieter der KI erhält dabei die Beobachtungen und Berichte dieser Organisation. Beobachtungen mit
                        rechtlicher Prüfung bleiben eine Entscheidung von Menschen.
                    </Trans>
                </p>
                <GuideList guides={assistantGuides(i18n, endpointOf(origin))} />
                <p>
                    <a className="font-semibold underline underline-offset-[0.2em]" href={`${page}#faq`}>
                        <Trans>Was ein Assistent darf und was nicht</Trans>
                    </a>
                </p>
            </div>
        </details>
    );
};
