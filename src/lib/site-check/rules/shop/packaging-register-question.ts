import { gate } from "@/lib/site-check/rules/shop/gate";
import { question, shipsGoods, STEP, verpackdg } from "@/lib/site-check/rules/shop/shared";
import { isHtml, parsedBody } from "@/lib/site-check/scan/html";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import { fold } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * VerpackDG § 6 Abs. 1: manufacturers must register with the Zentrale Stelle Verpackungsregister before they first make
 * packaging available, and § 6 Abs. 4 has the register publish the registered manufacturers with their registration number.
 * The Act has no duty to state the number on a site (the number appears only in the registration, the system participation and the
 * reports), so the register is where it can be checked, and the check cannot look into it. The rule asks the owner of a
 * shop that ships goods whether the shop is registered. It stays silent when a page names the register. Whether the shop is
 * a manufacturer in the sense of Regulation (EU) 2025/40, to which the Act refers, was not read and is not said.
 */

/** A page that names the register, its operator or the register number: the owner has answered the question on the site. */
const REGISTER_MENTION = /\blucid\b|verpackungsregister|\bzsvr\b/;

const packagingRegisterQuestion: RuleDefinition<ShopScan> = {
    basis: [verpackdg("6", "§ 6 Abs. 1 und 4")],
    evaluate: (input) => {
        const stopped = gate(input, { consumersOnly: false, skipWhen: [["physicalGoods", "no"]] });

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);
        const isShips = shipsGoods(input, site);
        // Every page that was read counts, the legal pages the sample did not bring in as well.
        const isRegisterNamed = input.http.pages.some((page) => page.status === 200 && isHtml(page) && REGISTER_MENTION.test(fold(parsedBody(page).text)));

        return isShips && !isRegisterNamed ? [question({ url: input.http.origin })] : [];
    },
    fix: {
        change: {
            de: "Klären, ob der Shop Hersteller von Verpackungen im Sinne des Gesetzes ist. Wenn ja, im Verpackungsregister LUCID der Zentralen Stelle Verpackungsregister registrieren und prüfen, dass der Eintrag im öffentlichen Register steht. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether the shop is a manufacturer of packaging under the Act. If it is, register in the LUCID packaging register of the Zentrale Stelle Verpackungsregister and check that the entry is in the public register. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Der Shop steht mit seiner Registrierungsnummer im öffentlichen Verpackungsregister, oder es ist festgehalten, dass er kein Hersteller im Sinne des Gesetzes ist.",
            en: "The shop is listed with its registration number in the public packaging register, or it is on record that it is not a manufacturer under the Act.",
        },
    },
    group: "shop",
    id: "shop-packaging-register-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Der Shop auf `{url}` scheint Waren zu versenden. Nach § 6 Abs. 1 VerpackDG müssen sich Hersteller vor dem erstmaligen Bereitstellen von Verpackungen bei der Zentralen Stelle Verpackungsregister registrieren lassen, und nach § 6 Abs. 4 veröffentlicht die Zentrale Stelle die registrierten Hersteller mit ihrer Registrierungsnummer im Internet. Auf den gelesenen Seiten wird das Verpackungsregister nicht genannt. Die Prüfung kann das Register nicht einsehen und nicht erkennen, ob der Shop Hersteller im Sinne des Gesetzes ist.",
            recommendation:
                "Prüfen, ob der Shop im Verpackungsregister LUCID registriert ist, falls er Hersteller im Sinne des Gesetzes ist. Die Rechtsfrage bleibt einer fachkundigen Prüfung vorbehalten.",
            title: "Frage zur Registrierung im Verpackungsregister LUCID",
        },
        en: {
            observation:
                "The shop at `{url}` appears to ship goods. Under § 6(1) VerpackDG, manufacturers must register with the Zentrale Stelle Verpackungsregister before they first make packaging available, and under § 6(4) the Zentrale Stelle publishes the registered manufacturers with their registration number on the internet. The pages that were read do not name the packaging register. The check cannot look into the register and cannot tell whether the shop is a manufacturer under the Act.",
            recommendation:
                "Check whether the shop is registered in the LUCID packaging register if it is a manufacturer under the Act. The legal question is for a qualified review.",
            title: "Question about the registration in the LUCID packaging register",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.goods,
};

export default packagingRegisterQuestion;
