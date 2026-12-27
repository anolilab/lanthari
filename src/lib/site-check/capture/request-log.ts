import type { Request } from "playwright-core";

import type { RefusedRequest } from "@/lib/site-check/capture/guard";
import { isMainDocumentRefusal } from "@/lib/site-check/capture/guard";
import { partyOfHost } from "@/lib/site-check/capture/party";
import type { CapturedRequest, CapturePhase } from "@/lib/site-check/snapshot";

/**
 * Keeps every request a page made, with the phase it was made in. A request is recorded when the browser first reports it,
 * so one the guard refuses is recorded too, as aborted. A refusal the browser has no request object for (the hop of a
 * redirect, a WebSocket) is kept by its URL and joins the record of the same URL when there is one. A request refused only
 * because it belongs to a frame (`refuseFrames`) is marked `isFrameRefused`: it is aborted like the others, but the host was
 * never contacted, and the consent rules report that the frame was not looked at.
 */

const MAX_URL_LENGTH = 2000;
const WEB_SOCKET = /^wss?:/i;

interface RequestLog {
    /** Marks a request as aborted: refused by the guard, or failed in the browser. */
    abort: (request: Request) => void;
    /** The requests made in a phase, with the initiator the browser reported. */
    forPhase: (phase: CapturePhase) => CapturedRequest[];
    /** True when the guard refused a document, so a navigation that then failed was refused, not broken. */
    hasRefusedDocument: () => boolean;
    initiator: (url: string, from: string) => void;
    /** Records a refusal. Pass the request when the browser has one. */
    refuse: (refused: RefusedRequest, request?: Request) => void;
    /** Forgets earlier refusals, so a load is judged by what was refused during it. */
    resetRefusals: () => void;
    see: (request: Request) => void;
    setPhase: (phase: CapturePhase) => void;
    /** Sets the site that decides first or third party, once the page has landed: the address asked for may redirect to another site. */
    setSite: (site: string) => void;
    setStatus: (request: Request, status: number) => void;
}

/**
 * Only web addresses are kept, on purpose. A `blob:` or `data:` worker is stopped by the guard and is not listed, and no
 * rule can need it to be: every rule that reads the requests reads their host and party (the third-party and the
 * choice-changes rules), and every one of them leaves out an aborted request, which a refused worker is. An address of
 * these schemes has no host, so listing it would add a request with an empty host that is judged third party, which would
 * make a rule see a contact that never happened. The guard's own tests show that such a worker never reaches the network.
 */
const isWeb = (url: string): boolean => URL.canParse(url) && ["http:", "https:"].includes(new URL(url).protocol);

const createRequestLog = (initialSite: string): RequestLog => {
    let site = initialSite;
    let phase: CapturePhase = "first-load";
    let hasRefused = false;
    const records = new Map<Request, CapturedRequest>();
    const all: CapturedRequest[] = [];
    const initiators = new Map<string, string>();

    const add = (url: string, resourceType: string, wasAborted: boolean): CapturedRequest => {
        const host = new URL(url).hostname;
        const record: CapturedRequest = { aborted: wasAborted, host, party: partyOfHost(host, site), phase, resourceType, url: url.slice(0, MAX_URL_LENGTH) };

        all.push(record);

        return record;
    };

    const see = (request: Request): CapturedRequest | undefined => {
        if (!records.has(request) && isWeb(request.url())) {
            records.set(request, add(request.url(), request.resourceType(), false));
        }

        return records.get(request);
    };

    return {
        abort: (request) => {
            const record = see(request);

            if (record) {
                record.aborted = true;
            }
        },
        forPhase: (wanted) =>
            all
                .filter((record) => record.phase === wanted)
                .map((record) => {
                    const from = initiators.get(record.url);
                    const party = partyOfHost(record.host, site);

                    return from === undefined ? { ...record, party } : { ...record, initiator: from, party };
                }),
        hasRefusedDocument: () => hasRefused,
        initiator: (url, from) => {
            if (!initiators.has(url)) {
                initiators.set(url, from);
            }
        },
        refuse: (refused, request) => {
            const isFrameRefused = refused.isFrameRefused === true;

            if (isMainDocumentRefusal(refused)) {
                hasRefused = true;
            }

            const record = request ? see(request) : undefined;

            if (record) {
                record.aborted = true;

                if (isFrameRefused) {
                    record.isFrameRefused = true;
                }

                return;
            }

            if (!(isWeb(refused.url) || WEB_SOCKET.test(refused.url)) || !URL.canParse(refused.url)) {
                return;
            }

            const url = refused.url.slice(0, MAX_URL_LENGTH);
            const existing = all.find((entry) => entry.url === url && entry.phase === phase);

            const entry = existing ?? add(refused.url, refused.resourceType, true);

            entry.aborted = true;

            if (isFrameRefused) {
                entry.isFrameRefused = true;
            }
        },
        resetRefusals: () => {
            hasRefused = false;
        },
        see: (request) => {
            see(request);
        },
        setPhase: (next) => {
            phase = next;
        },
        setSite: (next) => {
            site = next;
        },
        setStatus: (request, status) => {
            const record = see(request);

            if (record) {
                record.status = status;
            }
        },
    };
};

export type { RequestLog };
export { createRequestLog };
