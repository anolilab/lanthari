import { createServerFn } from "@tanstack/react-start";

import { readSiteFlags } from "~/lib/read-site-flags";
import type { SiteFlags } from "~/lib/site-flags";

/** Whether the MCP server is on (so the agent pages, the tile and the menu entries exist), whether the paid plans can be bought and whether the topic pages are linked and indexed. Read on the server from the Worker's variables. */
export const fetchSiteFlags = createServerFn({ method: "GET" }).handler(async (): Promise<SiteFlags> => readSiteFlags());
