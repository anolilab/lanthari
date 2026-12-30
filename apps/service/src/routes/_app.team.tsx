import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@lunora/react";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { api } from "../../lunora/_generated/api";
import { planById } from "../../lunora/plans";
import { can, canTeam, isClientRole } from "../../lunora/lib/permissions";
import { authClient } from "../auth-client";
import { useMe } from "~/components/app/me-context";
import { useOrgData } from "~/components/app/org-data";
import { PageHead } from "~/components/app/page-head";
import { InvitationsPanel, InviteForm, LeavePanel, MembersPanel, RoleNotes, SeatPanel, SupportPanel } from "~/components/app/team";
import { Photo } from "~/components/landing/page-sheet";
import { Card } from "~/components/ui/card";

export const Route = createFileRoute("/_app/team")({
    component: Page,
});

function Page() {
    const { t } = useLingui();
    const { organizationId, orgRole, userId } = useMe();
    const { plan } = useOrgData();
    const seatLimit = planById(plan.id).seats;
    const { data: org, refetch } = authClient.useActiveOrganization();
    const manages = canTeam(orgRole, "invitation.create");
    const support = useQuery(api.team.activity, can(orgRole, "team.activity") ? {} : "skip", { shardKey: organizationId });
    const [now] = useState(() => Date.now());
    const names = useMemo(() => new Map((org?.members ?? []).map((member) => [member.userId, member.user.name || member.user.email])), [org]);

    if (!org) {
        return (
            <>
                <PageHead title={t`Team`} />
                <Card aria-busy="true" className="h-40" />
            </>
        );
    }

    const pending = org.invitations.filter((invitation) => invitation.status === "pending" && new Date(invitation.expiresAt).getTime() > now);
    const ownerCount = org.members.filter((member) => member.role.split(",").includes("owner")).length;
    // A client takes no seat: neither the member nor the invitation counts against the plan's places.
    const memberCount = org.members.filter((member) => !isClientRole(member.role)).length;
    const seatInvitations = pending.filter((invitation) => !isClientRole(invitation.role));
    const full = memberCount + seatInvitations.length >= seatLimit;

    return (
        <>
            <PageHead
                subtitle={
                    <>
                        <Trans>
                            {memberCount} von {seatLimit} Plätzen belegt
                        </Trans>
                        {seatInvitations.length > 0 ? (
                            <>
                                , <Plural one="# Einladung offen" other="# Einladungen offen" value={seatInvitations.length} />
                            </>
                        ) : undefined}
                    </>
                }
                title={t`Team`}
            />
            <div className="grid gap-6">
                {/* The seats and the invitation in one window on the colour field, like the figures of the overview. */}
                <Photo className="-mx-4 -mt-8 px-4 py-8 md:-mx-8 md:px-8 md:py-10">
                    <div className="relative grid gap-px border bg-border shadow-[0_24px_60px_-24px_rgb(60_30_10/0.4)] @min-[48rem]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                        <SeatPanel limit={seatLimit} members={memberCount} pending={seatInvitations.length} />
                        <InviteForm className="rounded-none border-0 shadow-none" full={full} org={org} refetch={refetch} viewerRole={orgRole} />
                    </div>
                </Photo>
                <MembersPanel org={org} refetch={refetch} viewerId={userId} viewerRole={orgRole} />
                {manages ? <InvitationsPanel invitations={pending} org={org} refetch={refetch} /> : undefined}
                <div className="grid items-start gap-6 @min-[56rem]:grid-cols-2">
                    <RoleNotes />
                    <div className="grid gap-6">
                        <LeavePanel org={org} ownerCount={ownerCount} viewerRole={orgRole} />
                        {can(orgRole, "team.activity") ? <SupportPanel entries={support} names={names} /> : undefined}
                    </div>
                </div>
            </div>
        </>
    );
}
