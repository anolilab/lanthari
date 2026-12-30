import { createServerFn } from "@tanstack/react-start";

import { readSystemState } from "~/lib/system-status";
import type { SystemState } from "~/lib/system-status";

/** What the status page says right now. Asked through this service, so a visitor's browser contacts no other address. */
export const fetchSystemState = createServerFn({ method: "GET" }).handler(async (): Promise<SystemState> => readSystemState());
