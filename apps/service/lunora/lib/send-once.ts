/**
 * Sending one mail to a list of addresses, once. The claim says who may send: a delivery that finds it taken sends nothing.
 * A send that fails before anything went out gives the claim back, so the retry sends it; a partial send is not repeated.
 * Everything that touches the runtime is passed in, so the rules are testable without a Worker.
 */
import { errorCodeOf, type FailureLogger } from "./failure.js";

/** What every mail of the service is: a subject and a plain-text body, and an HTML body (`src/mail`) that says the same in the same words. */
export interface Mail {
    html?: string;
    subject: string;
    text: string;
}

/** A mail with the one-click unsubscribe header, which mail to a list of subscribers carries. */
export interface ListMail extends Mail {
    headers: { "List-Unsubscribe": string };
}

export interface SendOnceDeps<M extends Mail> {
    /** Takes the right to send under `key`; `false` when an earlier delivery already did. */
    claim: (key: string) => Promise<boolean>;
    /** Operator-visible failure line, supplied by the caller so the rule needs no Worker runtime. */
    log?: FailureLogger | undefined;
    release: (key: string) => Promise<void>;
    send: (mail: M & { to: string }) => Promise<void>;
}

/**
 * Answers whether the claim was taken, and how many mails went out. Claims `key`, then looks the recipients up and sends each one its mail, one after another so `sent` stays an accurate count
 * when a send fails part-way. `recipients` answers the addresses plus whatever the mail needs from the same lookup; `mail`
 * builds one recipient's message. Both run after the claim, so a failure in either gives it back.
 */
export const sendOnce = async <Context extends { emails: readonly string[] }, M extends Mail>(
    deps: SendOnceDeps<M>,
    key: string,
    recipients: () => Promise<Context>,
    mail: (context: Context, to: string) => M | Promise<M>,
): Promise<{ claimed: boolean; sent: number }> => {
    if (!(await deps.claim(key))) {
        return { claimed: false, sent: 0 };
    }

    let sent = 0;
    let total = 0;

    try {
        const context = await recipients();

        total = context.emails.length;

        for (const to of context.emails) {
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- sequential on purpose: `sent` counts the mails that went out, so a failure part-way leaves an accurate count and a partial send is never repeated
            await deps.send({ ...(await mail(context, to)), to });
            sent += 1;
        }
    } catch (error) {
        if (sent === 0) {
            await deps.release(key);
        } else {
            // A partial send is not repeated, so its remaining recipients would otherwise never learn of the failure.
            deps.log?.("mail.partial_send", { error: errorCodeOf(error), sent, total });
        }

        throw error;
    }

    return { claimed: true, sent };
};
