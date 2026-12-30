import { useSiteFlags } from "~/hooks/use-site-flags";
import type { AgentAccess } from "~/lib/site-flags";

/** Whether the agent pages exist and the origin they publish, from the root route's loader (see `useSiteFlags`). */
export const useAgentAccess = (): AgentAccess => useSiteFlags().agentAccess;
