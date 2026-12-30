import * as z from "zod";

import type { StateResult } from "@/lib/site-check/capture/state-result";
import pageText from "@/lib/site-check/rules/consent/page-text";
import { consentStateSchema } from "@/lib/site-check/skipped";
import type { ConsentState, PageSnapshot, StateCapture } from "@/lib/site-check/snapshot";
import { defineTicket } from "@/lib/site-check/ticket";

/**
 * A ticket carries one captured consent state from the request that captured it to the request that judges all four
 * (the envelope is in `../ticket.ts`).
 *
 * A capture is cut down before it is sealed. The page source is the one large part and one rule reads it, from the first
 * load without a click, so every other snapshot is sent without it and that one is sent whole. A capture that is too large
 * for a ticket is cut further: the source of that one snapshot is reduced to its text (without scripts, styles and tags, which
 * is all the rule reads), and the lists of links and requests are shortened. When it still does not fit there is no ticket:
 * the state counts as not tested, so a rule never reads a source that was cut and states that something is missing from it.
 */

const MAX_LINKS = 200;
const MAX_REQUESTS = 1500;

const bannerShapeSchema = z.looseObject({ isRecognised: z.boolean() });
const capturedShapeSchema = z.looseObject({ snapshots: z.array(z.unknown()), state: consentStateSchema, status: z.literal("captured") });
const notTestedShapeSchema = z.looseObject({ reason: z.string().trim(), state: consentStateSchema, status: z.literal("not-tested") });

/** The part of the shape the rules read. Authentication proves the server wrote it; this guards against a payload of another version. */
const resultShapeSchema = z.looseObject({ banner: bannerShapeSchema, capture: z.union([capturedShapeSchema, notTestedShapeSchema]) });

const reduceSnapshot = (snapshot: PageSnapshot, isTight: boolean): PageSnapshot => {
    const isSourceKept = snapshot.state === "none" && snapshot.phase === "first-load";
    const reduced = { ...snapshot, html: isSourceKept ? snapshot.html : "" };

    return isTight
        ? { ...reduced, html: pageText(reduced.html), links: reduced.links.slice(0, MAX_LINKS), requests: reduced.requests.slice(0, MAX_REQUESTS) }
        : reduced;
};

const reduceCapture = (capture: StateCapture, isTight: boolean): StateCapture =>
    capture.status === "captured" ? { ...capture, snapshots: capture.snapshots.map((snapshot) => reduceSnapshot(snapshot, isTight)) } : capture;

const consentTicket = defineTicket<StateResult>({
    cut: (result, isTight) => {
        return { banner: result.banner, capture: reduceCapture(result.capture, isTight) };
    },
    kind: "consent",
    shape: resultShapeSchema,
});

/** The ticket for one captured state of one site, or undefined when the capture does not fit into a ticket. */
const sealTicket = consentTicket.seal;

interface OpenOptions {
    now?: number | undefined;
    origin: string;
    state: ConsentState;
}

/**
 * The state a ticket carries, or undefined when the ticket was not made by this server, is too old, belongs to another
 * site or another state, or cannot be read. The reason is not told: a caller learns only that it did not count.
 */
const openTicket = (secret: string | undefined, ticket: string, { now, origin, state }: OpenOptions): StateResult | undefined => {
    const result = consentTicket.open(secret, ticket, { now, origin });

    return result?.capture.state === state ? result : undefined;
};

export { openTicket, sealTicket };
