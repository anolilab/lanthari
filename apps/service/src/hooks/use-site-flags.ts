import { rootRouteId, useMatch } from "@tanstack/react-router";

import { siteFlagsOfLoaderData } from "~/lib/site-flags";
import type { SiteFlags } from "~/lib/site-flags";

/** What the root route's loader read (see `~/lib/site-flags`). Off wherever there is no such loader, so a component rendered alone shows and links nothing behind a switch. */
export const useSiteFlags = (): SiteFlags => siteFlagsOfLoaderData(useMatch({ from: rootRouteId, select: (match) => match.loaderData, shouldThrow: false }));
