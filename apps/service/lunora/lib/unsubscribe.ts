/**
 * The unsubscribe link in alert mails. A GET only shows a confirmation (mail scanners fetch links; a fetch must not
 * change anything); the POST from that page removes the address. What the link may do is fixed by its signature.
 */
import { sign, verify } from "./signing.js";

export const PURPOSE = "unsubscribe";
/** The monthly client report's own purpose: a link from one kind of mail can never remove an address from the other. */
export const REPORT_PURPOSE = "report-unsubscribe";

/** The purpose of the mail after a scheduled check (`lunora/result-mails.ts`). Its link switches the mail off for the site, not for one address. */
export const RESULT_PURPOSE = "result-unsubscribe";

/** The path of each kind of link, which is also what its signature is bound to. */
const UNSUBSCRIBE_PATH = { [PURPOSE]: "/unsubscribe", [REPORT_PURPOSE]: "/unsubscribe/report", [RESULT_PURPOSE]: "/unsubscribe/result" } as const;

const escape = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

interface Copy {
    button: string;
    done: string;
    invalid: string;
    lead: string;
    title: string;
}

/** The words of the page for alert mails. */
const COPY: Record<"de" | "en", Copy> = {
    de: { button: "Abbestellen", done: "Du bekommst für diese Seite keine Meldungen mehr.", invalid: "Dieser Link ist nicht gültig.", lead: "Keine Meldungen mehr an", title: "Meldungen abbestellen" },
    en: { button: "Unsubscribe", done: "You will no longer get messages for this site.", invalid: "This link is not valid.", lead: "Stop sending messages to", title: "Unsubscribe from messages" },
};

/** The words of the page for the monthly client report: it says the report is stopped, not "messages". */
export const REPORT_COPY: Record<"de" | "en", Copy> = {
    de: { ...COPY.de, done: "Du bekommst für diese Seite keinen Monatsbericht mehr.", lead: "Keinen Monatsbericht mehr an", title: "Monatsbericht abbestellen" },
    en: { ...COPY.en, done: "You will no longer get the monthly report for this site.", lead: "Stop sending the monthly report to", title: "Unsubscribe from the monthly report" },
};

/** The words of the page for the mail after a scheduled check: it stops for everyone who gets it, so the page says that. */
export const RESULT_COPY: Record<"de" | "en", Copy> = {
    de: {
        ...COPY.de,
        button: "Abschalten",
        done: "Nach den regelmäßigen Prüfungen dieser Website kommt keine Mail mehr. In den Einstellungen der Website lässt sie sich wieder einschalten.",
        lead: "Die Mail nach jeder regelmäßigen Prüfung für alle Inhaber und Admins der Organisation abschalten. Dieser Link ging an",
        title: "Mail nach der Prüfung abschalten",
    },
    en: {
        ...COPY.en,
        button: "Switch off",
        done: "There will be no more mail after the regular checks of this site. You can switch it on again in the site's settings.",
        lead: "Switch off the mail after each regular check for all owners and admins of the organisation. This link was sent to",
        title: "Switch off the mail after the check",
    },
};

/** The page in the look of the site (DESIGN.md, "The Look"): a grey canvas, one flat white sheet with a hairline, a black button with a mono label. */
const LOOK =
    "body{margin:0;background:#f4f4f4;color:#1b1714;font:16px/1.55 Inter,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif}" +
    "main{max-width:32rem;margin:4rem auto;padding:2rem 1.75rem;background:#fff;border:1px solid #ebebeb}" +
    "@media(max-width:34rem){main{margin:0;border-width:0 0 1px}}" +
    "h1{margin:0 0 1rem;font-size:1.5rem;line-height:1.25;letter-spacing:-.015em}p{margin:0 0 1rem}" +
    "button{min-height:48px;padding:16px 28px;border:0;background:#1b1714;color:#fff;font:600 13px/16px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.1em;text-transform:uppercase;cursor:pointer}" +
    "button:focus-visible{outline:2px solid #1b1714;outline-offset:3px}";

const page = (copy: Copy, locale: "de" | "en", body: string, status = 200): Response =>
    new Response(
        `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${copy.title}</title><style>${LOOK}</style></head><body><main>${body}</main></body></html>`,
        { headers: { "cache-control": "no-store", "content-type": "text/html; charset=utf-8", "referrer-policy": "no-referrer" }, status },
    );

export interface UnsubscribeDeps {
    /** The words of the page; those for alert mails by default. */
    copy?: Record<"de" | "en", Copy>;
    /** What the link was signed for; alert mails by default. */
    purpose?: string;
    /** Removes the address on the organisation's shard; true when it was a recipient. */
    remove: (organizationId: string, siteId: string, email: string) => Promise<boolean>;
    secret: string;
}

export const handleUnsubscribe = async (request: Request, deps: UnsubscribeDeps): Promise<Response> => {
    const url = new URL(request.url);
    const form = request.method === "POST" ? new URLSearchParams(await request.text()) : url.searchParams;
    const [organizationId, siteId, email, signature] = [form.get("o"), form.get("s"), form.get("e"), form.get("sig")];
    const locale = (form.get("l") ?? url.searchParams.get("l")) === "en" ? "en" : "de";
    const copy = (deps.copy ?? COPY)[locale];

    if (!organizationId || !siteId || !email || !signature || !(await verify(deps.secret, signature, deps.purpose ?? PURPOSE, organizationId, siteId, email))) {
        return page(copy, locale, `<p>${copy.invalid}</p>`, 400);
    }

    if (request.method === "POST") {
        await deps.remove(organizationId, siteId, email);

        return page(copy, locale, `<p>${copy.done}</p>`);
    }

    const hidden = Object.entries({ e: email, l: locale, o: organizationId, s: siteId, sig: signature })
        .map(([name, value]) => `<input type="hidden" name="${name}" value="${escape(value)}">`)
        .join("");

    return page(copy, locale, `<h1>${copy.title}</h1><p>${copy.lead} <strong>${escape(email)}</strong>.</p><form method="post">${hidden}<button type="submit">${copy.button}</button></form>`);
};

/**
 * The signed link in a mail that takes one address off one site's list: `o` the organisation, `s` the site, `e` the address and `l`
 * the language of the page. `handleUnsubscribe` verifies exactly this signature, over the same four fields.
 */
export const unsubscribeUrl = async (secret: string, base: string, purpose: keyof typeof UNSUBSCRIBE_PATH, link: { e: string; l: "de" | "en"; o: string; s: string }): Promise<string> =>
    `${base}${UNSUBSCRIBE_PATH[purpose]}?${new URLSearchParams({ ...link, sig: await sign(secret, purpose, link.o, link.s, link.e) })}`;
