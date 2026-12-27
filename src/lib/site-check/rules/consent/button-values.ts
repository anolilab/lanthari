import { classifyBannerButton } from "@/lib/site-check/consent/labels";
import { truncateQuote } from "@/lib/site-check/message";
import { dsk, guarded, isFirstLayer, notTested, STEP } from "@/lib/site-check/rules/consent/shared";
import type { CapturedButton, ConsentCapture } from "@/lib/site-check/snapshot";
import type { MessageValues, RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * C06 of plan 003. The measured values of the accept and the reject button side by side: size, font size and weight,
 * colours, contrast ratio, position and whether it is in the viewport. There is no pass or fail. The DSK sets no number
 * for any of them (Rz. 127), so the rule reports the values and leaves the comparison to a person. The reject button of
 * the first layer is taken, or the one of the second layer when there is none on the first. Without both buttons, or when the banner was recognised but not read (`readBannerButtons`), the
 * result is `not-tested`.
 */

const valuesOf = (prefix: "accept" | "reject", button: CapturedButton): MessageValues => {
    return {
        [`${prefix}Background`]: truncateQuote(button.background),
        [`${prefix}Color`]: truncateQuote(button.color),
        [`${prefix}Contrast`]: button.contrast === undefined ? "?" : Math.round(button.contrast * 100) / 100,
        [`${prefix}FontSize`]: button.fontSize,
        [`${prefix}FontWeight`]: button.fontWeight,
        [`${prefix}Height`]: Math.round(button.bounds.height),
        [`${prefix}InViewport`]: String(button.isInViewport),
        [`${prefix}Width`]: Math.round(button.bounds.width),
        [`${prefix}X`]: Math.round(button.bounds.x),
        [`${prefix}Y`]: Math.round(button.bounds.y),
    };
};

const evaluate = (capture: ConsentCapture, buttons: CapturedButton[]): RuleResult[] => {
    const accept = buttons.find((button) => isFirstLayer(button) && classifyBannerButton(button.text) === "accept");
    const rejects = buttons.filter((button) => classifyBannerButton(button.text) === "reject");
    const reject = rejects.find((button) => isFirstLayer(button)) ?? rejects[0];

    if (accept === undefined || reject === undefined) {
        return notTested(capture, "button-missing");
    }

    return [{ state: "owner-question", values: { ...valuesOf("accept", accept), ...valuesOf("reject", reject), rejectLayer: reject.layer ?? "?" } }];
};

const buttonValues: RuleDefinition<ConsentCapture> = {
    basis: [dsk("Rz. 135, 130, 131, 127")],
    evaluate: guarded({ banner: true, bannerRead: true, phases: [["none", "first-load"]], states: ["none", "reject", "accept"] }, evaluate),
    fix: {
        change: {
            de: "Größe, Schrift, Farbe, Kontrast und Position der Schaltflächen zum Akzeptieren und Ablehnen im Stil des Banners vergleichen und festlegen, ob beide als gleichwertige Alternativen wirken. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Compare size, font, colour, contrast and position of the accept and reject buttons in the banner's styles and decide whether both read as equal alternatives. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Im Browser sind beide Schaltflächen des Banners im Sichtbereich zu sehen, und die Entscheidung über ihre Gleichwertigkeit ist festgehalten.",
            en: "In the browser, both banner buttons are visible in the viewport, and the decision about their equivalence is on record.",
        },
    },
    group: "consent",
    id: "consent-button-values",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Akzeptieren: {acceptWidth} × {acceptHeight} px, Schrift {acceptFontSize} px in Stärke {acceptFontWeight}, Text `{acceptColor}` auf `{acceptBackground}`, Kontrast {acceptContrast}, Position {acceptX}/{acceptY}, im Sichtbereich `{acceptInViewport}`. Ablehnen (Ebene `{rejectLayer}`): {rejectWidth} × {rejectHeight} px, Schrift {rejectFontSize} px in Stärke {rejectFontWeight}, Text `{rejectColor}` auf `{rejectBackground}`, Kontrast {rejectContrast}, Position {rejectX}/{rejectY}, im Sichtbereich `{rejectInViewport}`. Die Orientierungshilfe nennt keine Zahlen für Größe, Farbe oder Kontrast. Deshalb werden nur die gemessenen Werte nebeneinander gestellt, ohne Urteil.",
            recommendation:
                "Die Werte vergleichen und entscheiden, ob beide Schaltflächen als gleichwertige Alternativen wirken. Die Einordnung bleibt einer fachkundigen Prüfung vorbehalten.",
            title: "Messwerte der Schaltflächen zum Akzeptieren und Ablehnen",
        },
        en: {
            observation:
                "Accept: {acceptWidth} × {acceptHeight} px, font {acceptFontSize} px at weight {acceptFontWeight}, text `{acceptColor}` on `{acceptBackground}`, contrast {acceptContrast}, position {acceptX}/{acceptY}, in the viewport `{acceptInViewport}`. Reject (layer `{rejectLayer}`): {rejectWidth} × {rejectHeight} px, font {rejectFontSize} px at weight {rejectFontWeight}, text `{rejectColor}` on `{rejectBackground}`, contrast {rejectContrast}, position {rejectX}/{rejectY}, in the viewport `{rejectInViewport}`. The guidance sets no number for size, colour or contrast. So the measured values are only shown side by side, without a verdict.",
            recommendation: "Compare the values and decide whether both buttons read as equal alternatives. The assessment is for a qualified review.",
            title: "Measured values of the accept and reject buttons",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.choiceDesign,
};

export default buttonValues;
