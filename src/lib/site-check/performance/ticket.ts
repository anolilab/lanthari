import * as z from "zod";

import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { defineTicket } from "@/lib/site-check/ticket";

/**
 * A ticket carries the page speed measurement from the request that ran it in a browser to the request that judges it. It
 * is encrypted and authenticated like the other tickets (the envelope is in `../ticket.ts`), lasts 15 minutes and belongs to
 * one site, and a ticket of another kind never opens as this one. The measurement is small (five pages of numbers), so it is
 * never cut; one that still does not fit gets no ticket and the rules report "not tested". Whether the measurement is used
 * at all is decided in `from-ticket.ts`.
 */

/** The part of the shape the rules read. Authentication proves the server wrote it; this guards against a payload of another version. */
const pageShapeSchema = z.looseObject({
    role: z.string().trim(),
    state: z.enum(["measured", "not-measured"]),
    url: z.string().trim(),
});
const scanShapeSchema = z.looseObject({ pages: z.array(pageShapeSchema) });

const performanceTicket = defineTicket<PerformanceScan>({
    cut: (scan) => scan,
    kind: "performance",
    shape: scanShapeSchema,
});

/** The ticket for the measurement of one site, or undefined when it does not fit into a ticket. */
const sealPerformanceTicket = performanceTicket.seal;

/** The measurement a ticket carries, or undefined when the ticket was not made by this server, is too old, belongs to another site or kind, or cannot be read. */
const openPerformanceTicket = performanceTicket.open;

export { openPerformanceTicket, sealPerformanceTicket };
