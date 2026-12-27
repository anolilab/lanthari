import { truncateQuote } from "@/lib/site-check/message";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { absent, elektrog, STEP, unreadReason } from "@/lib/site-check/rules/shop/shared";
import { isHtml, parsedBody } from "@/lib/site-check/scan/html";
import { deviceProducts } from "@/lib/site-check/shop/goods";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import { fold } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * ElektroG § 6 Abs. 3: every manufacturer states its registration number when offering and on invoices. Who is a
 * manufacturer is defined in § 3 Nr. 9 (own name or brand, first import into Germany, distance sale from abroad). A shop that
 * only resells other makers' devices is a distributor and has no number to state. The rule cannot tell the shop's role, so it
 * says what it found (a heading that names a device, no number on the pages that were read, the imprint included) and quotes the duty
 * of the manufacturer. The number is read leniently: the word WEEE followed by digits within a short distance counts, so a
 * spelling the rule does not know stays silent. The example address is the first one in code-point order and stands in plain text, so the finding's anchor
 * is the rule's id whatever page a check read first, and the result's `page` names the example.
 */

/** The word WEEE and, within a short distance, a run of at least six digits: a number-like mention in any spelling. */
const NUMBER_MENTION = /weee\D{0,40}\d{6,}/;

const weeeNumberMissing: RuleDefinition<ShopScan> = {
    basis: [elektrog("3", "§ 3 Nr. 9"), elektrog("6", "§ 6 Abs. 2 und 3")],
    evaluate: (input) => {
        const stopped = gate(input, { consumersOnly: false, skipWhen: [["physicalGoods", "no"]] });

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);
        const device = deviceProducts(site);

        if (device === undefined) {
            return [];
        }

        // A number in the imprint is where it is usually stated, so a missing or unread imprint means the absence proves nothing.
        const imprint = site.legal.get("imprint");

        if (imprint === undefined) {
            return [{ state: "not-tested", values: { reason: "no-legal-page" } }];
        }

        if (imprint.page === undefined) {
            return [{ state: "not-tested", values: { reason: unreadReason(input.http, imprint.url) } }];
        }

        // Every page that was read counts, the legal pages the sample did not bring in as well.
        const isMentioned = input.http.pages.some((page) => page.status === 200 && isHtml(page) && NUMBER_MENTION.test(fold(parsedBody(page).text)));

        if (isMentioned) {
            return [];
        }

        // The result about the example page names it, so a later check that did not read that page does not take the finding for settled. A gap in what was read stays a result of its own.
        return absent(site, { count: device.count, product: device.product, url: truncateQuote(device.url) }).map((result) =>
            result.state === "not-found-by-text-search" ? { ...result, page: device.url } : result,
        );
    },
    fix: {
        change: {
            de: "Klären, ob der Shop Hersteller im Sinne des ElektroG ist, etwa weil er Geräte unter eigenem Namen oder eigener Marke anbietet oder sie erstmals aus dem Ausland nach Deutschland bringt. Wenn ja, bei den Geräten und auf den Rechnungen die Registrierungsnummer angeben, im Format `WEEE-Reg.-Nr. DE` mit den Ziffern, und sie auch im Impressum nennen. Wenn nein, prüfen, dass die Hersteller der Geräte registriert sind. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether the shop is a manufacturer under the ElektroG, for example because it offers devices under its own name or brand or brings them to Germany from abroad for the first time. If it is, state the registration number with the devices and on invoices, in the form `WEEE-Reg.-Nr. DE` with the digits, and name it in the imprint as well. If it is not, check that the manufacturers of the devices are registered. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Auf der Produktseite oder im Impressum steht die WEEE-Registrierungsnummer, oder es ist festgehalten, dass der Shop kein Hersteller im Sinne des Gesetzes ist.",
            en: "The product page or the imprint shows the WEEE registration number, or it is on record that the shop is not a manufacturer under the law.",
        },
    },
    group: "shop",
    id: "shop-weee-number-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf {url} kann ein Elektrogerät angeboten werden, nach der Überschrift „{product}“. Auf den gelesenen Seiten, das Impressum eingeschlossen, wurde keine WEEE-Registrierungsnummer gefunden. Nach § 6 Abs. 3 ElektroG muss jeder Hersteller beim Anbieten und auf Rechnungen seine Registrierungsnummer angeben. Hersteller ist nach § 3 Nr. 9 ElektroG unter anderem, wer Geräte unter eigenem Namen oder eigener Marke anbietet, sie erstmals aus einem anderen Staat auf den deutschen Markt bringt oder sie aus dem Ausland direkt an Endnutzer in Deutschland verkauft. Welche Rolle der Shop hat, kann die Prüfung nicht erkennen.",
            recommendation:
                "Klären, ob der Shop Hersteller im Sinne des Gesetzes ist. Wenn ja, die Registrierungsnummer angeben. Wenn der Shop Geräte anderer Hersteller verkauft, prüfen, dass diese Hersteller registriert sind, denn nach § 6 Abs. 2 ElektroG dürfen Vertreiber Geräte nicht registrierter Hersteller nicht zum Verkauf anbieten. Die Prüfung sucht nur im Text, die Rechtsfrage bleibt einer fachkundigen Prüfung vorbehalten.",
            title: "Keine WEEE-Registrierungsnummer bei einem angebotenen Elektrogerät gefunden",
        },
        en: {
            observation:
                "An electrical device may be offered at {url}, going by the heading “{product}”. No WEEE registration number was found on the pages that were read, the imprint included. Under § 6(3) ElektroG every manufacturer must state its registration number when offering and on invoices. Under § 3 no. 9 ElektroG a manufacturer is, among others, whoever offers devices under its own name or brand, brings them to the German market from another state for the first time, or sells them directly to end users in Germany from abroad. The check cannot tell which role the shop has.",
            recommendation:
                "Find out whether the shop is a manufacturer under the law. If it is, state the registration number. If the shop sells devices of other manufacturers, check that those manufacturers are registered, because under § 6(2) ElektroG distributors may not offer devices of unregistered manufacturers for sale. The check searches the text only, and the legal question is for a qualified review.",
            title: "No WEEE registration number found for an electrical device on offer",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.goods,
};

export default weeeNumberMissing;
