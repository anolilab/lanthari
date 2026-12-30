import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { SubscriptionError } from "@lunora/react";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { authClient } from "../auth-client";
import { AdminCheck } from "~/components/admin/admin-check";
import { AdminFigures } from "~/components/admin/admin-figures";
import { AdminFrame } from "~/components/admin/admin-frame";
import { AdminPage as AdminArea } from "~/components/admin/admin-page";
import { AdminOrganizations } from "~/components/admin/admin-organizations";
import { AdminPartners } from "~/components/admin/admin-partners";
import { AdminSubscriptions } from "~/components/admin/admin-subscriptions";
import { AdminUsers } from "~/components/admin/admin-users";
import { RedirectToSignIn } from "~/components/app/redirect-to-sign-in";
import { Card } from "~/components/ui/card";
import { SERVICE_NAME } from "~/brand";
import type { AdminTab } from "~/lib/admin";
import { parseAdminTab } from "~/lib/admin";
import { NOINDEX_NOFOLLOW } from "~/lib/seo";

interface AdminSearch {
    tab?: AdminTab;
}

export const Route = createFileRoute("/admin")({
    component: AdminPage,
    // The first tab is the URL without a tab; any other value reads as the first.
    validateSearch: (search: Record<string, unknown>): AdminSearch => {
        const tab = parseAdminTab(search["tab"]);

        return { tab: tab === "nutzer" ? undefined : tab };
    },
    head: ({ match }) => ({ meta: [NOINDEX_NOFOLLOW, { title: `${match.context.i18n._(msg`Plattform-Verwaltung`)} · ${SERVICE_NAME}` }] }),
});

/**
 * The platform admin view: users, organisations, subscriptions, partners, the free check and the figures, one area each (`?tab=`).
 *
 * Organisations come from the `.global()` `saas_organizations` projection and subscriptions from the root shard's billing
 * tables, the two cross-tenant reads the shard model allows, each one read, no fan-out. Both are paged, and the organisation
 * search, filter and totals run on the server. Users come from better-auth, which also enforces what this screen does to
 * them: a suspension is a ban, and impersonation is better-auth's own.
 *
 * Every read refuses anyone without the platform admin role (better-auth's `user.role`), so this route needs no gate of its
 * own beyond sending a visitor who is not signed in to the sign-in page. Each tab hands the refusal up, so a visitor without the role reads one
 * sentence whichever tab the URL names. Make yourself an admin by setting your `user.role` to `admin` in D1, see the README.
 */
function AdminPage() {
    const { t } = useLingui();
    const { tab } = Route.useSearch();
    const { data: session, error: sessionError, isPending: sessionPending } = authClient.useSession();
    // A query the server refuses never resolves, so a tab would load forever. The refusal arrives here instead.
    const [failure, setFailure] = useState<{ refused: boolean }>();

    const onFailure = (error: SubscriptionError): void => {
        setFailure({ refused: error.code === "FORBIDDEN" || error.code === "UNAUTHORIZED" });
    };
    const onRefused = (): void => {
        setFailure({ refused: true });
    };

    // Someone who is not signed in at all goes to the sign-in page; signed in without the role, the refusal below says so.
    if (!sessionPending && !session && !sessionError) {
        return <RedirectToSignIn />;
    }

    if (failure) {
        return (
            <AdminFrame tab={tab}>
                <AdminArea title={t`Plattform-Verwaltung`}>
                    <Card className="max-w-2xl p-6">
                        <p role="alert">{failure.refused ? <Trans>Diese Seite ist für Plattform-Admins.</Trans> : <Trans>Die Admin-Ansicht konnte nicht geladen werden. Versuche es noch einmal.</Trans>}</p>
                    </Card>
                </AdminArea>
            </AdminFrame>
        );
    }

    let content: ReactNode;

    if (tab === "organisationen") {
        content = <AdminOrganizations onFailure={onFailure} />;
    } else if (tab === "abos") {
        content = <AdminSubscriptions onFailure={onFailure} />;
    } else if (tab === "partner") {
        content = <AdminPartners onFailure={onFailure} />;
    } else if (tab === "pruefung") {
        content = <AdminCheck />;
    } else if (tab === "kennzahlen") {
        content = <AdminFigures onFailure={onFailure} />;
    } else {
        // Until the session is known no row can tell which one is the viewer's, so none offers an action.
        content = <AdminUsers onRefused={onRefused} viewerId={session?.user.id} />;
    }

    return <AdminFrame tab={tab}>{content}</AdminFrame>;
}
