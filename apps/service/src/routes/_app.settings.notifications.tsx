import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useAction, useMutation, useQuery } from "@lunora/react";
import { createFileRoute } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../lunora/_generated/api";
import type { ChannelRow } from "../../lunora/alert-channels";
import { can } from "../../lunora/lib/permissions";
import { Field } from "~/components/app/field";
import { Loading } from "~/components/app/missing";
import { PlanGate } from "~/components/app/plan-gate";
import { useMe, type Shard } from "~/components/app/me-context";
import { SettingsHead } from "~/components/app/settings-tabs";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { usePostHog } from "~/hooks/use-posthog";
import { errorMessage } from "~/lib/errors";

export const Route = createFileRoute("/_app/settings/notifications")({
    component: NotificationsPage,
});

type Kind = ChannelRow["kind"];

/** Where the alerts go besides the mail: Slack, Teams, Discord, Telegram, Google Chat and a signed webhook. Owners and admins; plans with alerts. */
function NotificationsPage(): ReactNode {
    const { t } = useLingui();
    const { organizationId, orgRole } = useMe();
    const allowedRole = can(orgRole, "alerts.manage");
    const shard = { shardKey: organizationId };
    const current = useQuery(api.alert_channels.list, {}, shard);
    const listed = useQuery(api.sites.list, {}, shard);

    return (
        <>
            <SettingsHead subtitle={t`Meldungen auch in Slack, Teams, Discord, Telegram, Google Chat oder an einen eigenen Webhook schicken`} />
            <div className="mb-6 grid gap-6">
                {allowedRole ? undefined : (
                    <p className="text-body-sm">
                        <Trans>Dafür brauchst du die Rolle Admin oder Inhaber.</Trans>
                    </p>
                )}
                {allowedRole && (current === undefined || listed === undefined) ? <Loading /> : undefined}
                {allowedRole && current !== undefined && listed !== undefined && !current.allowed ? (
                    <PlanGate className="max-w-[48rem]" id="plan-h" title={<Trans>Mit Pro oder Agency</Trans>}>
                        <Trans>Neue Beobachtungen kommen dann auch dort an, wo dein Team arbeitet, nicht nur per E-Mail.</Trans>
                    </PlanGate>
                ) : undefined}
                {allowedRole && current?.allowed === true && listed !== undefined ? (
                    // The channels that exist take the width, the form for another sits beside them; in a narrow column the form comes first.
                    <div className="grid items-start gap-6 @min-[56rem]:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
                        <div className="@min-[56rem]:sticky @min-[56rem]:top-4 @min-[56rem]:col-start-2 @min-[56rem]:row-start-1">
                            <Add count={current.channels.length} max={current.max} shard={shard} sites={listed.sites.map(({ site }) => ({ id: String(site._id), name: site.name }))} />
                        </div>
                        <div className="@min-[56rem]:col-start-1 @min-[56rem]:row-start-1">
                            <Channels channels={current.channels} shard={shard} sites={new Map(listed.sites.map(({ site }) => [String(site._id), site.name]))} />
                        </div>
                    </div>
                ) : undefined}
            </div>
        </>
    );
}

const Add = ({ count, max, shard, sites }: { count: number; max: number; shard: Shard; sites: { id: string; name: string }[] }): ReactNode => {
    const { i18n, t } = useLingui();
    const { call: add, pending } = useAction(api.alert_channels.add);
    const { capture } = usePostHog();
    const [kind, setKind] = useState<Kind>("slack");
    const [siteId, setSiteId] = useState("");
    const [url, setUrl] = useState("");
    const [token, setToken] = useState("");
    const [chatId, setChatId] = useState("");
    const [failure, setFailure] = useState<string>();
    const [secret, setSecret] = useState<string>();
    const kindId = useId();
    const siteIdField = useId();
    const urlId = useId();
    const tokenId = useId();
    const chatIdField = useId();

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);
        setSecret(undefined);

        try {
            const result = await add(kind === "telegram" ? { chatId: chatId.trim(), kind, siteId: siteId === "" ? null : (siteId as never), token: token.trim() } : { kind, siteId: siteId === "" ? null : (siteId as never), url: url.trim() }, shard);

            setSecret(result.secret);
            capture("alert_channel_added", { kind });
            setUrl("");
            setToken("");
            setChatId("");
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <Card aria-labelledby="add-h" role="region">
            <CardHeader>
                <CardTitle className="font-title text-title font-semibold" id="add-h">
                    <Trans>Neuer Kanal</Trans>
                </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
                <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
                    <Field id={kindId} label={t`Wohin`}>
                        <OptionSelect id={kindId} onValueChange={setKind} value={kind}>
                            <option value="slack">Slack</option>
                            <option value="teams">Microsoft Teams</option>
                            <option value="discord">Discord</option>
                            <option value="telegram">Telegram</option>
                            <option value="googlechat">Google Chat</option>
                            <option value="webhook">{t`Eigener Webhook (signiert)`}</option>
                        </OptionSelect>
                    </Field>
                    <Field hint={<Trans>Jede Website der Organisation, oder nur eine.</Trans>} id={siteIdField} label={t`Für`}>
                        <OptionSelect aria-describedby={`${siteIdField}-hint`} id={siteIdField} onValueChange={setSiteId} value={siteId}>
                            <option value="">{t`Alle Websites`}</option>
                            {sites.map((site) => (
                                <option key={site.id} value={site.id}>
                                    {site.name}
                                </option>
                            ))}
                        </OptionSelect>
                    </Field>
                    {kind === "telegram" ? (
                        <>
                            <Field hint={<Trans>Den Token vergibt @BotFather, wenn du einen Bot anlegst.</Trans>} id={tokenId} label={t`Bot-Token`}>
                                <Input aria-describedby={`${tokenId}-hint`} autoComplete="off" id={tokenId} onChange={(event) => setToken(event.target.value)} required spellCheck={false} type="password" value={token} />
                            </Field>
                            <Field hint={<Trans>Die Nummer des Chats oder Kanals, oder @name eines öffentlichen Kanals. Der Bot muss dort Mitglied sein.</Trans>} id={chatIdField} label={t`Chat-ID`}>
                                <Input aria-describedby={`${chatIdField}-hint`} autoComplete="off" id={chatIdField} onChange={(event) => setChatId(event.target.value)} required spellCheck={false} value={chatId} />
                            </Field>
                        </>
                    ) : (
                        <Field hint={<Hint kind={kind} />} id={urlId} label={t`Webhook-Adresse`}>
                            <Input aria-describedby={`${urlId}-hint`} autoComplete="off" id={urlId} inputMode="url" onChange={(event) => setUrl(event.target.value)} required spellCheck={false} type="password" value={url} />
                        </Field>
                    )}
                    {failure ? (
                        <p className="text-body-sm text-destructive" role="alert">
                            {failure}
                        </p>
                    ) : undefined}
                    <div className="flex flex-wrap items-center gap-3">
                        <Button disabled={pending || count >= max} type="submit">
                            <Trans>Kanal hinzufügen</Trans>
                        </Button>
                        <p className="text-caption text-muted-foreground">
                            {count} / {max}
                        </p>
                    </div>
                </form>
                <div aria-live="polite" className="grid gap-2 rounded-md border border-dashed p-3 empty:sr-only">
                    {secret ? (
                        <>
                            <p className="text-body-sm font-semibold">
                                <Trans>Das Geheimnis zum Prüfen der Signatur. Kopiere es jetzt, es wird nur dieses eine Mal angezeigt.</Trans>
                            </p>
                            <code className="overflow-x-auto rounded-sm bg-tint p-2 font-mono text-caption break-all">{secret}</code>
                            <p className="text-caption text-muted-foreground">
                                <Trans>Die Signatur steht im Header X-Lanthari-Signature: t=…,v1=…, ein HMAC-SHA256 über „t.Body“.</Trans>
                            </p>
                        </>
                    ) : undefined}
                </div>
            </CardContent>
        </Card>
    );
};

const Hint = ({ kind }: { kind: Kind }): ReactNode => {
    switch (kind) {
        case "discord": {
            return <Trans>Beginnt mit https://discord.com/api/webhooks/. Die Adresse steht in den Einstellungen des Kanals unter Integrationen.</Trans>;
        }
        case "googlechat": {
            return <Trans>Beginnt mit https://chat.googleapis.com/v1/spaces/. Die Adresse legst du im Space unter Apps und Integrationen an.</Trans>;
        }
        case "slack": {
            return <Trans>Beginnt mit https://hooks.slack.com/services/. Die Adresse legst du in deiner Slack-App unter Incoming Webhooks an.</Trans>;
        }
        case "teams": {
            return <Trans>Die Adresse eines Workflows mit dem Auslöser „Beim Empfang einer Teams-Webhookanforderung“. Die alten Office-365-Connectoren gibt es nicht mehr.</Trans>;
        }
        case "telegram": {
            return undefined;
        }
        case "webhook": {
            return <Trans>Eine https-Adresse auf dem Standardport. Wir senden JSON per POST und signieren es.</Trans>;
        }
    }
};

const Channels = ({ channels, shard, sites }: { channels: ChannelRow[]; shard: Shard; sites: Map<string, string> }): ReactNode => {
    const { i18n } = useLingui();
    const { call: test } = useAction(api.alert_channels.test);
    const { mutate: remove } = useMutation(api.alert_channels.remove);
    const { mutate: setEnabled } = useMutation(api.alert_channels.setEnabled);
    const [results, setResults] = useState<Record<string, string>>({});

    const run = async (channel: ChannelRow): Promise<void> => {
        setResults((before) => ({ ...before, [channel.id]: "…" }));

        try {
            const { receipt } = await test({ channelId: channel.id as never }, shard);

            setResults((before) => ({ ...before, [channel.id]: receiptWord(receipt, i18n) }));
        } catch (error) {
            setResults((before) => ({ ...before, [channel.id]: errorMessage(error, i18n) }));
        }
    };

    return (
        <section aria-labelledby="list-h" className="grid gap-3">
            <h2 className="font-title text-title font-semibold" id="list-h">
                <Trans>Kanäle</Trans>
            </h2>
            {channels.length === 0 ? (
                <p className="rounded-md border border-dashed p-6 text-body-sm text-muted-foreground">
                    <Trans>Noch keine.</Trans>
                </p>
            ) : (
                <ul className="divide-y rounded-md border">
                    {channels.map((channel) => (
                        <li className="grid gap-2 p-3" key={channel.id}>
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="font-semibold">{kindName(channel.kind)}</p>
                                    <p className="text-caption text-muted-foreground">
                                        {channel.host} · …{channel.hint} · {channel.siteId === null ? <Trans>Alle Websites</Trans> : (sites.get(channel.siteId) ?? "")}
                                    </p>
                                    <p className="text-caption text-muted-foreground">
                                        {channel.enabled ? <Trans>An</Trans> : <Trans>Abgeschaltet</Trans>}
                                        {channel.lastAt === null || channel.lastStatus === null ? "" : ` · ${receiptWord(channel.lastStatus, i18n)} · ${i18n.date(new Date(channel.lastAt), { dateStyle: "medium", timeStyle: "short" })}`}
                                    </p>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <Button onClick={() => void run(channel)} size="sm" variant="outline">
                                        <Trans>Test senden</Trans>
                                    </Button>
                                    <Button onClick={() => void setEnabled({ channelId: channel.id as never, enabled: !channel.enabled }, shard)} size="sm" variant="outline">
                                        {channel.enabled ? <Trans>Abschalten</Trans> : <Trans>Einschalten</Trans>}
                                    </Button>
                                    <Button onClick={() => void remove({ channelId: channel.id as never }, shard)} size="sm" variant="outline">
                                        <Trans>Entfernen</Trans>
                                    </Button>
                                </div>
                            </div>
                            <p aria-live="polite" className="text-body-sm empty:sr-only">
                                {results[channel.id] || undefined}
                            </p>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
};

const kindName = (kind: Kind): string => ({ discord: "Discord", googlechat: "Google Chat", slack: "Slack", teams: "Microsoft Teams", telegram: "Telegram", webhook: "Webhook" })[kind];

const receiptWord = (receipt: NonNullable<ChannelRow["lastStatus"]>, i18n: ReturnType<typeof useLingui>["i18n"]): string => {
    switch (receipt) {
        case "gone": {
            return i18n._(msg`Das Ziel gibt es nicht mehr`);
        }
        case "ok": {
            return i18n._(msg`Angekommen`);
        }
        case "rejected": {
            return i18n._(msg`Abgelehnt`);
        }
        case "unavailable": {
            return i18n._(msg`Nicht erreichbar`);
        }
    }
};
