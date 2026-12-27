import { useQuery } from "@lunora/react";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { api } from "../../lunora/_generated/api";
import { Loading, Missing } from "~/components/app/missing";
import { useMe } from "~/components/app/me-context";
import { SiteHead } from "~/components/app/site-tabs";
import { StatementDraftPanel } from "~/components/app/statement-draft";
import { asSiteId } from "~/lib/ids";

export const Route = createFileRoute("/_app/sites/$siteId/accessibility")({
    component: StatementPage,
});

function StatementPage() {
    const { siteId } = Route.useParams();
    const { organizationId } = useMe();
    const shard = { shardKey: organizationId };
    const [missing, setMissing] = useState(false);
    const data = useQuery(api.sites.get, { siteId: asSiteId(siteId) }, { ...shard, onError: () => setMissing(true) });

    if (data === undefined) {
        return missing ? <Missing kind="site" /> : <Loading />;
    }

    return (
        <SiteHead current="barrierefreiheit" legalAreaEnabled={data.legalAreaEnabled} site={data.site} siteId={siteId}>
            <StatementDraftPanel shard={shard} siteId={siteId} />
        </SiteHead>
    );
}
