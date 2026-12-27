import { Trans, useLingui } from "@lingui/react/macro";
import { useAction } from "@lunora/react";
import { useState } from "react";
import type { ReactNode } from "react";

import { authClient } from "~/auth-client";
import { OptionSelect } from "~/components/ui/option-select";
import type { Shard } from "~/components/app/me-context";
import { errorMessage } from "~/lib/errors";
import { cn } from "~/lib/utils";
import { assigneeOfLabel } from "~/lib/intl/messages";
import { api } from "../../../lunora/_generated/api";
import { asSiteId } from "~/lib/ids";

export interface Person {
    id: string;
    name: string;
}

/** The organisation's members as people to assign to: name, or the address when the person has no name. */
export const useMembers = (): Person[] => {
    const { data: organization } = authClient.useActiveOrganization();

    return (organization?.members ?? []).map((member) => ({ id: member.userId, name: member.user.name || member.user.email })).sort((a, b) => a.name.localeCompare(b.name));
};

/** Who works on a finding: a select that saves on change for those who may triage, the name for everyone else. */
export const AssigneeSelect = ({
    anchor,
    assigneeId,
    canTriage,
    shard,
    siteId,
    title,
}: {
    anchor: string;
    assigneeId: string | null;
    canTriage: boolean;
    shard: Shard;
    siteId: string;
    title: string;
}): ReactNode => {
    const { i18n, t } = useLingui();
    const people = useMembers();
    const { call: assign, pending } = useAction(api.assignees.assign);
    const [failure, setFailure] = useState<string>();
    // Someone no longer in the organisation is cleared on the server; until then the value is still shown, as what it is.
    const known = assigneeId === null || people.some((person) => person.id === assigneeId);
    const name = people.find((person) => person.id === assigneeId)?.name;

    const change = async (next: string): Promise<void> => {
        if (pending) {
            return;
        }

        setFailure(undefined);

        try {
            await assign({ anchor, assigneeId: next === "" ? null : next, siteId: asSiteId(siteId) }, shard);
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    if (!canTriage) {
        return <span className="text-body-sm text-muted-foreground">{name ?? (assigneeId === null ? t`nicht zugewiesen` : t`ehemaliges Mitglied`)}</span>;
    }

    return (
        <div className="grid gap-1">
            {/* Dimmed, not disabled, while it saves: see `StatusSelect`. */}
            <OptionSelect aria-label={assigneeOfLabel(i18n, title)} className={cn("w-auto", pending && "opacity-50")} onValueChange={(next) => void change(next)} size="sm" value={assigneeId ?? ""}>
                <option value="">{t`nicht zugewiesen`}</option>
                {known ? undefined : <option value={assigneeId ?? ""}>{t`ehemaliges Mitglied`}</option>}
                {people.map((person) => (
                    <option key={person.id} value={person.id}>
                        {person.name}
                    </option>
                ))}
            </OptionSelect>
            {failure ? (
                <p className="max-w-[20rem] text-body-sm" role="alert">
                    {failure}
                </p>
            ) : undefined}
        </div>
    );
};

/** The entries of the "assigned to" filter: the three that are not a person, then the people. Called, not rendered, so the select can read the options. */
export const assigneeFilterOptions = (people: readonly Person[]): ReactNode => (
    <>
        <option value="">
            <Trans>alle</Trans>
        </option>
        <option value="me">
            <Trans>ich</Trans>
        </option>
        <option value="nobody">
            <Trans>niemand</Trans>
        </option>
        {people.map((person) => (
            <option key={person.id} value={person.id}>
                {person.name}
            </option>
        ))}
    </>
);
