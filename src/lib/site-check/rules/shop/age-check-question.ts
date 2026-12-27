import { truncateQuote } from "@/lib/site-check/message";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { juschg, question, STEP } from "@/lib/site-check/rules/shop/shared";
import { nicotineProducts } from "@/lib/site-check/shop/goods";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * JuSchG § 10 Abs. 3 and 4: tobacco products and other nicotine products, and nicotine-free e-cigarettes and their containers,
 * may not be offered to children and young people in mail order or handed to them by mail order. § 1 Abs. 4 says what mail order
 * is: a paid transaction by post or electronic dispatch without personal contact, or without technical or other measures that
 * ensure no dispatch to minors. The rule asks the owner of a shop with such a product how that is ensured. It names no method.
 * Alcohol is not covered: § 9 names no mail order, so there is no clear duty to ask about. The example address is the first one in code-point order and
 * stands in plain text, so the finding's anchor is the rule's id whatever page a check read first.
 */

const ageCheckQuestion: RuleDefinition<ShopScan> = {
    basis: [juschg("10", "§ 10 Abs. 3 und 4"), juschg("1", "§ 1 Abs. 4")],
    evaluate: (input) => {
        const stopped = gate(input, { consumersOnly: false, skipWhen: [["physicalGoods", "no"]] });

        if (stopped) {
            return stopped;
        }

        const product = nicotineProducts(shopSiteOf(input.http));

        // The result is about the page it names, so a later check that did not read that page does not take the question for settled.
        return product === undefined
            ? []
            : [{ ...question({ count: product.count, product: product.product, url: truncateQuote(product.url) }), page: product.url }];
    },
    fix: {
        change: {
            de: "Klären, wie der Shop sicherstellt, dass Tabakwaren und nikotinhaltige Erzeugnisse Kindern und Jugendlichen weder im Versandhandel angeboten noch an sie abgegeben werden, und diese Vorkehrung einrichten. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out how the shop ensures that tobacco products and nicotine products are neither offered to children and young people in mail order nor handed to them, and put that safeguard in place. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Es ist festgehalten, wie der Shop sicherstellt, dass diese Ware Kindern und Jugendlichen weder angeboten noch an sie abgegeben wird.",
            en: "It is on record how the shop ensures that these goods are neither offered to children and young people nor handed to them.",
        },
    },
    group: "shop",
    id: "shop-age-check-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf {url} wird ein Produkt angeboten, das nach seiner Überschrift zu den Tabakwaren oder nikotinhaltigen Erzeugnissen gehören kann, „{product}“. Nach § 10 Abs. 3 JuSchG dürfen Tabakwaren und andere nikotinhaltige Erzeugnisse Kindern und Jugendlichen weder im Versandhandel angeboten noch im Wege des Versandhandels abgegeben werden. Nach § 10 Abs. 4 gilt das auch für nikotinfreie Erzeugnisse wie elektronische Zigaretten oder elektronische Shishas und für deren Behältnisse. Versandhandel ist nach § 1 Abs. 4 jedes entgeltliche Geschäft per Post oder elektronischem Versand ohne persönlichen Kontakt oder ohne Vorkehrungen, die einen Versand an Minderjährige ausschließen.",
            recommendation:
                "Klären, wie der Shop sicherstellt, dass diese Ware nur an Volljährige angeboten und versendet wird. Die Prüfung liest nur die Überschrift, die Rechtsfrage bleibt einer fachkundigen Prüfung vorbehalten.",
            title: "Frage zur Altersprüfung bei Tabakwaren und nikotinhaltigen Erzeugnissen",
        },
        en: {
            observation:
                "A product is offered at {url} that may be a tobacco or nicotine product according to its heading, “{product}”. Under § 10(3) JuSchG, tobacco products and other nicotine products may be neither offered to children and young people in mail order nor handed to them by mail order. Under § 10(4) this also applies to nicotine-free products such as electronic cigarettes or electronic shishas and to their containers. Under § 1(4), mail order is any paid transaction by post or electronic dispatch without personal contact or without safeguards that rule out dispatch to minors.",
            recommendation:
                "Find out how the shop ensures that these goods are offered and shipped only to adults. The check reads only the heading, and the legal question is for a qualified review.",
            title: "Question about the age check for tobacco and nicotine products",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.goods,
};

export default ageCheckQuestion;
