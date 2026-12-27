import { useQuery } from "@lunora/react";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { api } from "../../lunora/_generated/api";
import { can } from "../../lunora/lib/permissions";
import { useMe } from "~/components/app/me-context";
import { Loading, Missing } from "~/components/app/missing";
import { PageChanges } from "~/components/app/page-changes";
import { SiteHead } from "~/components/app/site-tabs";
import { asSiteId } from "~/lib/ids";

export const Route = createFileRoute("/_app/sites/$siteId/changes")({
    component: ChangesPage,
});

function ChangesPage() {
    const { siteId } = Route.useParams();
    const { organizationId, orgRole } = useMe();
    const shard = { shardKey: organizationId };
    const [missing, setMissing] = useState(false);
    const data = useQuery(api.sites.get, { siteId: asSiteId(siteId) }, { ...shard, onError: () => setMissing(true) });

    if (data === undefined) {
        return missing ? <Missing kind="site" /> : <Loading />;
    }

    return (
        <SiteHead current="aenderungen" legalAreaEnabled={data.legalAreaEnabled} site={data.site} siteId={siteId}>
            <PageChanges canManage={can(orgRole, "sites.update")} shard={shard} siteId={siteId} />
        </SiteHead>
    );
}
