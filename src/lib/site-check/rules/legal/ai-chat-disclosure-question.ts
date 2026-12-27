import type { PageResponse } from "@/lib/site-check/http-types";
import type { LegalInput } from "@/lib/site-check/legal/input";
import { truncateQuote } from "@/lib/site-check/message";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { vendorOnPage } from "@/lib/site-check/rules/legal/page-hosts";
import { ask } from "@/lib/site-check/rules/legal/shared";
import { aiAct } from "@/lib/site-check/rules/legal/sources";
import { isHtml } from "@/lib/site-check/scan/html";
import { isReadPage, startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { matchHost, vendorRegistry } from "@/lib/site-check/vendors/registry";

/**
 * A chat of a vendor of chatbot platforms is on the site. Art. 50 para. 1 of the AI
 * Regulation is a duty of the providers of such a system: people must be told that they are talking to an AI, at the latest at
 * the first interaction, unless that is obvious. The rule asks the owner whether the chat says so. It does not put the duty on
 * the site and does not say whether the chat uses AI, which cannot be seen from outside.
 *
 * The chat is recognised by the vendor's hosts: in the addresses a page loads (scripts, frames), in its inline scripts (a
 * loader that builds the address) and in the third-party hosts the browser saw on the start page. A mention in the text of a
 * page or a link to the vendor does not count.
 */

const chatbotVendors = vendorRegistry.filter((entry) => entry.role === "chatbot");

/** The vendor whose host the page loads from (a script, frame or other resource address) or names in an inline script. */
const chatVendorOnPage = (page: PageResponse): string | undefined => vendorOnPage(page, chatbotVendors)?.vendor;

const evaluate = (input: LegalInput): RuleResult[] => {
    const seen = new Map<string, string>();

    for (const page of input.http.pages) {
        const vendor = isReadPage(page) && page.status === 200 && isHtml(page) ? chatVendorOnPage(page) : undefined;

        if (vendor !== undefined && !seen.has(vendor)) {
            seen.set(vendor, page.finalUrl);
        }
    }

    const landed = startPage(input.http)?.finalUrl ?? input.http.origin;

    const hosts = input.hosts ?? [];

    for (const host of hosts) {
        const vendor = matchHost(chatbotVendors, host)?.vendor;

        if (vendor !== undefined && !seen.has(vendor)) {
            seen.set(vendor, landed);
        }
    }

    return [...seen].map(([vendor, url]) => ask({ url: truncateQuote(url), vendor }));
};

const aiChatDisclosureQuestionRule: RuleDefinition<LegalInput> = {
    basis: [aiAct("Art. 50 Abs. 1 und 5")],
    evaluate,
    fix: {
        change: {
            de: "Klären, ob der Chat eine künstliche Intelligenz einsetzt. Wenn ja, dafür sorgen, dass er vor oder mit der ersten Nachricht sagt, dass man mit einem KI-System schreibt, zum Beispiel in der Begrüßung oder in einem Hinweis am Eingabefeld. Bei den Einstellungen des Anbieters nachsehen, ob es dafür eine Option gibt. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether the chat uses artificial intelligence. If it does, make sure it says before or with the first message that the person is writing with an AI system, for example in the greeting or in a note at the input field. Check the provider's settings for an option for this. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Beim Öffnen des Chats steht, noch bevor eine Nachricht geschrieben wird, dass es sich um ein KI-System handelt.",
            en: "When the chat is opened, it says before any message is written that it is an AI system.",
        },
    },
    group: "legal-pages",
    id: "legal-ai-chat-disclosure-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde ein Chat von {vendor} gefunden. {vendor} ist ein Anbieter von Chatbot-Plattformen. Ob dieser Chat eine künstliche Intelligenz nutzt, lässt sich von außen nicht erkennen. Art. 50 Abs. 1 der KI-Verordnung verpflichtet die Anbieter eines KI-Systems, das mit Menschen spricht, dafür zu sorgen, dass diese erfahren, dass sie mit einem KI-System sprechen, es sei denn, das ist offensichtlich. Nach Art. 50 Abs. 5 geschieht das spätestens bei der ersten Interaktion. Wer in diesem Fall Anbieter und wer Betreiber im Sinne der Verordnung ist, hängt von der Einrichtung ab. Sagt der Chat vor oder zu Beginn des Gesprächs, dass er eine KI ist?",
            recommendation: [
                "Klären, ob der Chat eine KI nutzt und ob er das zu Beginn sagt, und den Hinweis sonst ergänzen. Die Prüfung erkennt den Chat nur an der Adresse seines Anbieters.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Frage zum Hinweis auf eine KI im Chat",
        },
        en: {
            observation:
                "A chat from {vendor} was found on `{url}`. {vendor} is a provider of chatbot platforms. Whether this chat uses artificial intelligence cannot be seen from outside. Art. 50(1) of the AI Regulation requires the providers of an AI system that talks to people to ensure that those people are informed that they are talking to an AI system, unless that is obvious. Under Art. 50(5) this happens at the latest at the first interaction. Who is the provider and who is the deployer in this case depends on the setup. Does the chat say before or at the start of the conversation that it is an AI?",
            recommendation: [
                "Find out whether the chat uses an AI and whether it says so at the start, and add the note if not. The check recognises the chat only by its provider's address.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Question about the note that a chat is an AI",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-ai-chat",
};

export default aiChatDisclosureQuestionRule;
