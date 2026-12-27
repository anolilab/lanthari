import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { authClient } from "../../auth-client";
import { Gate, GateBody } from "./gate";
import { OrganizationPicker } from "./organization-picker";
import { RedirectToSignIn } from "./redirect-to-sign-in";

/** `/auth/organizations`: the visitor's organisations to open or remove, and the form for another one, on one screen. */
export const OrganizationsPage = (): ReactNode => {
    const { data: session, error, isPending } = authClient.useSession();
    const { data: organizations } = authClient.useListOrganizations();
    const { data: active } = authClient.useActiveOrganization();

    if (!isPending && !session && !error) {
        return <RedirectToSignIn />;
    }

    return (
        <Gate title={<Trans>Organisationen</Trans>}>
            <GateBody>
                <p className="text-muted-foreground">
                    {organizations?.length ? (
                        <Trans>Öffne eine Organisation oder lege eine neue an. Zwischen ihnen wechselst du jederzeit in der Navigation.</Trans>
                    ) : (
                        <Trans>Lege die Organisation für dein Unternehmen oder deine Agentur an. Danach fügst du die erste Website hinzu.</Trans>
                    )}
                </p>
            </GateBody>
            <OrganizationPicker activeId={active?.id} organizations={organizations ?? []} />
        </Gate>
    );
};
