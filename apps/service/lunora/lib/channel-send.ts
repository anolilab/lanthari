/**
 * Sends one alert to one channel and says what came of it (`Receipt`). Two paths, by how far the destination can be trusted:
 *
 * - A chat provider (Slack, Teams, Discord, Telegram, Google Chat) is sent from the Worker. Its address must be one of the
 *   provider's own hosts (`lib/channel-url.ts`), and that allow-list is what makes it safe. As a second layer the host is resolved
 *   over DNS-over-HTTPS and every A and AAAA address must be public. The Worker cannot pin the connection to the answer, so a window
 *   remains between the check and the send; with the allow-list in front of it, it cannot be used to reach an address of the
 *   customer's choosing. No redirect is followed (a 3xx is a failure), the DNS lookups and the send share one deadline of 5 seconds, and no answer body is read.
 * - The generic webhook goes to an address the customer chose. The engine sends it (`callEngineDeliver`), which pins the
 *   connection to a checked address, so there is no window at all.
 *
 * Everything that touches the network is passed in, so the rules are tested with a fake `fetch`.
 */
import { receiptOf } from "./channel-breaker.js";
import type { Receipt } from "./channel-breaker.js";
import { bodyFor } from "./channel-payload.js";
import type { AlertMessage } from "./channel-payload.js";
import { checkChannelUrl, HOST_RULES, isTelegramChat, isTelegramToken, telegramUrl } from "./channel-url.js";
import type { ChannelKind } from "./channel-url.js";
import { resolveAddresses } from "./doh.js";
import type { DeliverAnswer } from "./engine.js";
import { isPublicAddress } from "./public-address.js";
import { signWebhook } from "./webhook-sign.js";

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** What a channel holds once its sealed text is opened. */
export interface ChannelTarget {
    /** Telegram: the chat. */
    chatId?: string | undefined;
    kind: ChannelKind;
    /** The webhook's signing secret. */
    secret?: string | undefined;
    /** Telegram: the bot token. */
    token?: string | undefined;
    /** Slack, Teams, Discord, Google Chat and the webhook: the address. */
    url?: string | undefined;
}

export interface SendDeps {
    /** The engine's delivery, for the webhook. */
    deliver: (input: { body: string; headers: Record<string, string>; url: string }) => Promise<DeliverAnswer>;
    /** The Worker's `fetch`, for chat. */
    fetch: Fetch;
    now: () => number;
    /** How long the lookup and the send may take together; production leaves it at 5 seconds. */
    timeoutMs?: number | undefined;
    /** The allow-list. Production passes none; a test passes its own. */
    rules?: typeof HOST_RULES | undefined;
    /**
     * Development only (`import.meta.env.DEV`; the caller reads it): send chat messages to this origin instead, over plain http, with no
     * DNS check, so the local checks can reach a fake endpoint. The allow-list still decides what may be saved.
     */
    testOrigin?: string | undefined;
}

export interface SendOutcome {
    receipt: Receipt;
    status: number;
}

const TIMEOUT_MS = 5000;

const rejected: SendOutcome = { receipt: "rejected", status: 0 };

/** Resolves to the receipt of a chat send, or a refusal before anything is sent. */
const sendChat = async (target: ChannelTarget, body: unknown, deps: SendDeps): Promise<SendOutcome> => {
    // One deadline for the DNS check and the send together.
    const deadline = AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS);
    let destination: URL;

    if (target.kind === "telegram") {
        if (!isTelegramToken(target.token ?? "") || !isTelegramChat(target.chatId ?? "")) {
            return rejected;
        }

        destination = telegramUrl(target.token as string);
    } else {
        const checked = checkChannelUrl(target.kind as Exclude<ChannelKind, "telegram">, target.url ?? "", deps.rules);

        if (!checked.ok) {
            return rejected;
        }

        destination = checked.url;
    }

    if (deps.testOrigin !== undefined) {
        destination = new URL(`${destination.pathname}${destination.search}`, deps.testOrigin);
    } else {
        // Fail closed: no answer, an answer with an address that is not public, or a name with no address is no send.
        const addresses = await resolveAddresses(deps.fetch, destination.hostname, deadline);

        if (addresses === undefined) {
            return { receipt: "unavailable", status: 0 };
        }

        if (!addresses.every((address) => isPublicAddress(address))) {
            return rejected;
        }
    }

    try {
        const response = await deps.fetch(destination.toString(), {
            body: JSON.stringify(body),
            headers: { "content-type": "application/json" },
            method: "POST",
            redirect: "manual",
            signal: deadline,
        });

        // The status is all that is read; the body is dropped unread.
        await response.body?.cancel().catch(() => undefined);

        return { receipt: receiptOf(response.status), status: response.status };
    } catch {
        return { receipt: "unavailable", status: 0 };
    }
};

const sendWebhook = async (target: ChannelTarget, message: AlertMessage, deps: SendDeps): Promise<SendOutcome> => {
    const checked = checkChannelUrl("webhook", target.url ?? "");

    if (!checked.ok || target.secret === undefined) {
        return rejected;
    }

    const body = JSON.stringify(bodyFor("webhook", message));
    const signature = await signWebhook(target.secret, Math.floor(deps.now() / 1000), body);
    const answer = await deps.deliver({
        body,
        headers: { "content-type": "application/json", "x-lanthari-delivery": crypto.randomUUID(), "x-lanthari-event": message.event, "x-lanthari-signature": signature },
        url: checked.url.toString(),
    });

    return { receipt: receiptOf(answer.status, answer.reason), status: answer.status };
};

/** Sends `message` to the channel. Never throws. */
export const sendToChannel = async (target: ChannelTarget, message: AlertMessage, deps: SendDeps): Promise<SendOutcome> => {
    try {
        return target.kind === "webhook" ? await sendWebhook(target, message, deps) : await sendChat(target, bodyFor(target.kind, message, target.chatId), deps);
    } catch {
        return { receipt: "unavailable", status: 0 };
    }
};
