import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";

import * as z from "zod";

import { isOnOtherSite } from "@/lib/site-check/capture/party";
import type { NotRunReason } from "@/lib/site-check/http-types";
import type { BrowserStep, BrowserTickets, Skipped } from "@/lib/site-check/skipped";

/**
 * The envelope every ticket of the site check shares. A ticket carries a result from the request that made it in a hosted
 * browser (one consent state, the accessibility scan) to the request that judges them all. The visitor's browser holds it
 * in between and sends it back unread. It is encrypted and authenticated with a key derived from the server's secret: the
 * visitor cannot read what the hosted browser saw, and cannot post a result the server did not make, which would give
 * them a report with a site's name on it. Nothing is stored on the server. A ticket belongs to one site and one kind,
 * lasts 15 minutes, and a ticket of one kind never opens as another.
 *
 * What a ticket holds is `{ body, issuedAt, kind, origin, version }`: the result sits in `body`, apart from the fields the
 * envelope itself checks.
 */

const VERSION = 3;
const MAX_AGE_MS = 15 * 60 * 1000;
/** Instances may differ a little in their clocks. */
const CLOCK_SKEW_MS = 60_000;
/** Longest ticket accepted, in characters. A real one is a fraction of this. */
const MAX_TICKET_CHARS = 400_000;
const MAX_DECOMPRESSED_BYTES = 8 * 1024 * 1024;
const MIN_SECRET_CHARS = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** What every ticket holds around its body. Authentication proves the server wrote it; the shape is checked all the same before it is used. */
const envelopeSchema = z.object({ body: z.unknown(), issuedAt: z.number(), kind: z.string().trim(), origin: z.string().trim(), version: z.number() });

/**
 * A 256-bit key for one purpose, derived from the server's secret (HKDF-SHA-256). The purpose is the HKDF `info`, so two
 * purposes never share a key: "site-check-ticket" seals the tickets, "site-check-visitor" names a visitor.
 */
const deriveKey = (secret: string, purpose: string): Buffer => Buffer.from(hkdfSync("sha256", secret, "", purpose, 32));

const keyOf = (secret: string): Buffer => deriveKey(secret, "site-check-ticket");

/** True when the secret is long enough to derive a key from. A shorter one disables the browser path rather than weakening it. */
const isSecretUsable = (secret: string | undefined): secret is string => secret !== undefined && secret.length >= MIN_SECRET_CHARS;

const encrypt = (secret: string, json: string): string => {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", keyOf(secret), iv);
    const compressed = brotliCompressSync(json, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } });

    return Buffer.concat([iv, cipher.update(compressed), cipher.final(), cipher.getAuthTag()]).toString("base64url");
};

const decrypt = (secret: string, ticket: string): string | undefined => {
    const bytes = Buffer.from(ticket, "base64url");

    if (bytes.length <= IV_BYTES + TAG_BYTES) {
        return undefined;
    }

    try {
        const decipher = createDecipheriv("aes-256-gcm", keyOf(secret), bytes.subarray(0, IV_BYTES));

        decipher.setAuthTag(bytes.subarray(-TAG_BYTES));

        const compressed = Buffer.concat([decipher.update(bytes.subarray(IV_BYTES, -TAG_BYTES)), decipher.final()]);

        return brotliDecompressSync(compressed, { maxOutputLength: MAX_DECOMPRESSED_BYTES }).toString("utf8");
    } catch {
        return undefined;
    }
};

interface TicketDefinition<T> {
    /**
     * The value cut down for a ticket. Called with `isTight` false first, and with true only when that did not fit; the tight
     * cut must be smaller than the first. A value that does not fit even then gets no ticket.
     */
    cut: (value: T, isTight: boolean) => T;
    /** What the ticket holds, so a ticket of one kind never opens as another. */
    kind: string;
    /** The part of the value's shape that is read after opening. Loose on purpose: it guards against a body of another version, and the type `T` is what the caller says it holds. */
    shape: z.ZodType;
}

interface OpenOptions {
    now?: number | undefined;
    origin: string;
}

interface Ticket<T> {
    /**
     * The value a ticket carries, or undefined when the ticket was not made by this server (or with a secret that is unusable
     * or missing), is too old, belongs to another site or another kind, cannot be read, or whose body does not fit the shape.
     * The reason is not told: a caller learns only that it did not count.
     */
    open: (secret: string | undefined, ticket: string, options: OpenOptions) => T | undefined;

    /**
     * The ticket for a value of one site, or undefined when it does not fit `MAX_TICKET_CHARS`, or when the text it holds is
     * longer than opening accepts (`MAX_DECOMPRESSED_BYTES`): a very repetitive value is small once compressed and would be
     * sealed but never open.
     */
    seal: (secret: string, origin: string, value: T, now?: number) => string | undefined;
}

/** Defines one kind of ticket: how its value is cut to fit, and how it is sealed and opened. */
const defineTicket = <T>({ cut, kind, shape }: TicketDefinition<T>): Ticket<T> => {
    const bodySchema = z.custom<T>((value) => shape.safeParse(value).success, "The ticket does not have the expected shape.");

    const sealOne = (secret: string, origin: string, body: T, now: number): string | undefined => {
        const json = JSON.stringify({ body, issuedAt: now, kind, origin, version: VERSION });

        if (Buffer.byteLength(json) > MAX_DECOMPRESSED_BYTES) {
            return undefined;
        }

        const ticket = encrypt(secret, json);

        return ticket.length <= MAX_TICKET_CHARS ? ticket : undefined;
    };

    return {
        open: (secret, ticket, { now = Date.now(), origin }) => {
            // The key of a short or empty secret can be worked out, so a ticket made with one proves nothing about who made it.
            if (!isSecretUsable(secret) || ticket.length > MAX_TICKET_CHARS) {
                return undefined;
            }

            const text = decrypt(secret, ticket);

            if (text === undefined) {
                return undefined;
            }

            try {
                const envelope = envelopeSchema.parse(JSON.parse(text));
                const isCurrent = envelope.version === VERSION && now - envelope.issuedAt <= MAX_AGE_MS && envelope.issuedAt <= now + CLOCK_SKEW_MS;

                return isCurrent && envelope.kind === kind && envelope.origin === origin ? bodySchema.parse(envelope.body) : undefined;
            } catch {
                return undefined;
            }
        },
        seal: (secret, origin, value, now = Date.now()) => {
            for (const isTight of [false, true]) {
                const ticket = sealOne(secret, origin, cut(value, isTight), now);

                if (ticket !== undefined) {
                    return ticket;
                }
            }

            return undefined;
        },
    };
};

/** What a scan taken from a ticket has to hold for `scanFromTicket`: pages with a role and an address. */
interface TicketedScan {
    pages: ReadonlyArray<{ role?: string | undefined; url: string }>;
}

interface ScanFromTicketOptions<T extends TicketedScan> {
    /** The browser step, which names its ticket in `BrowserTickets` and its reason in `Skipped`. */
    key: Extract<BrowserStep, "accessibility" | "performance">;
    /** The scan that says why the step gave nothing: every rule reports it as not tested. */
    missing: (reason: NotRunReason) => T;
    open: Ticket<T>["open"];
}

/**
 * The scan the rules read, from the ticket a visitor's page sends back. Whatever is wrong with the ticket, the answer is a scan
 * that says so and carries the reason, so the rules report it as not tested, never as a run without findings: the reason the
 * page gave for a missing ticket (`skipped`), else that no browser was available; a ticket that is not usable counts as no
 * browser too.
 *
 * The browser may have been sent to another site than the page loader reached, and the report is named after the site the
 * loader reached. A scan whose start page is on another site is not used, and says so with `site-differs`.
 */
const scanFromTicket =
    <T extends TicketedScan>({ key, missing, open }: ScanFromTicketOptions<T>) =>
    (secret: string | undefined, origin: string, tickets: BrowserTickets, landedUrl: string, skipped: Skipped = {}): T => {
        const ticket = tickets[key];

        if (ticket === undefined) {
            return missing(skipped[key] ?? "browser-unavailable");
        }

        const scan = open(secret, ticket, { origin });
        const start = scan?.pages.find((page) => page.role === "start");

        if (scan === undefined || start === undefined) {
            return missing("browser-unavailable");
        }

        return isOnOtherSite(start.url, landedUrl) ? missing("site-differs") : scan;
    };

export type { OpenOptions, Ticket };
export { defineTicket, deriveKey, isSecretUsable, MAX_AGE_MS, MAX_TICKET_CHARS, scanFromTicket };
