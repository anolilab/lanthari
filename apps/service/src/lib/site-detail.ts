import type { ReturnOf } from "@lunora/react";

import type { api } from "../../lunora/_generated/api";

/** What `sites.get` answers for one website: the site with its client's name, its pages, the plan's limits and the legal-area switches. */
export type SiteDetail = ReturnOf<typeof api.sites.get>;

export type Site = SiteDetail["site"];
