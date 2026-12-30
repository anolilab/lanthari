/* eslint-disable sonarjs/regex-complexity -- word lists: one alternative per word, matched against folded page text */

/**
 * The word patterns of the shop rules. They are matched against folded text (see `text.ts`): lower case, `ä` `ö` `ü` `ß`
 * written as `a` `o` `u` `s`. A pattern is a text search and a hint, never proof: the rules word every result that way.
 */

/** A price in euros: `12,90 €`, `1.299,00 EUR`, `€ 12`. */
const PRICE = /\b(?:\d{1,3}(?:[.\s]\d{3}){1,3}|\d{1,9})[.,]\d{2}\s?(?:€|eur\b|euro\b)|(?:€|eur\b)\s?\d{1,9}(?:[.,]\d{2})?/;

const ADD_TO_CART = /in den (?:warenkorb|einkaufswagen|korb)|zum warenkorb hinzufugen|add to (?:cart|basket|bag)|jetzt kaufen|buy now/;

const CART_TEXT = /^(?:warenkorb|einkaufswagen|zur kasse|checkout|(?:shopping )?cart|basket)\b/;

const CART_PATH = /\/(?:warenkorb|einkaufswagen|cart|basket|checkout|kasse)(?:\/|$|\?)/;

/** Markers of shop systems in the source or in the generator tag. */
const SHOP_SYSTEM = /woocommerce|cdn\.shopify\.com|shopify\.theme|shopware|magento|prestashop|oxid-esales|bigcommerce|jtl-shop|gambio|xt:commerce/;

const SUBSCRIPTION = /\b(?:abo|abos|abonnement|abonnieren|mitgliedschaft|subscription|subscribe|membership)\b/;

/** The words around "newsletter", cut from the text before it is searched for a subscription: a free newsletter is not a paid contract. */
const NEWSLETTER_CONTEXT = /[^.!?]{0,40}newsletter[^.!?]{0,40}/g;

/** A link that changes state on the shop (adds, removes, logs out). The page loader never requests it. */
const STATE_CHANGING =
    /add-to-cart|add_to_cart|\/cart\/add|[?&](?:add|action|remove|delete|logout)\b|logout|abmelden|entfernen|wishlist|wunschliste|\/checkout/;

const PRODUCT_PATH = /\/(?:produkt|produkte|product|products|artikel|article|item|shop|p)\//;

/** Withdrawal information found in the text of a page that is not the withdrawal page itself. */
const WITHDRAWAL_MENTION = /widerrufsbelehrung|widerrufsrecht|right of withdrawal|cancellation policy/;

const WITHDRAWAL_PERIOD = /14 tage|vierzehn tage|14-tage|14 days|fourteen days/;

/** The model withdrawal form: its name, or the opening words of Anlage 2 (`Hiermit widerrufe(n) ich/wir`). */
const MODEL_FORM = /muster-?\s?widerrufsformular|widerrufsformular|hiermit widerrufe/;

/** The statement that the consumer bears the return costs. */
const RETURN_COSTS =
    /kosten der rucksendung|rucksendekosten|ruckversandkosten|ruckgabekosten|rucksendung.{0,40}kosten|return (?:shipping )?costs?|cost of (?:the )?return/;

/** Words of an information link about withdrawal, which is not the withdrawal function. */
const WITHDRAWAL_INFO_LABEL =
    /belehrung|bedingung|frist|hinweis|widerrufsrecht|widerrufsformular|widerrufsinformation|information|agb|geschaftsbedingungen|ruckgabe|retoure|right of withdrawal|policy/;

const WITHDRAWAL_WORD = /widerruf|withdraw/;

/** Words of a label about withdrawing consent, not a contract: such a link is not the withdrawal function or information. */
const CONSENT_WORDS = /einwilligung|cookie|consent|newsletter|zustimmung|datenschutz|privacy|tracking/;

/** A page that is about data protection or the imprint, whose "Widerrufsrecht" is the right to withdraw consent. */
const PRIVACY_PATH = /datenschutz|privacy|impressum|imprint|cookie/;

/** Starts at a word boundary, so `erkundigen` and `fachkundig` do not count. */
const CANCELLATION_WORD = /\bkundig|\bkuendig|\bcancel/;

const VAT_NOTICE =
    /(?:inkl|inklusive|incl|including)\.?\s{0,3}(?:(?:der|aller|die)\s{1,3})?(?:gesetzl[a-z]{0,8}\.?\s{0,3})?(?:\d{1,2}(?:[.,]\d{1,2})?\s?%\s{0,3})?(?:mwst|ust|umsatzsteuer|mehrwertsteuer|vat|tax)|(?:mwst|umsatzsteuer|mehrwertsteuer)\.?\s{0,3}(?:inkl|enthalten)|enthalten[a-z]{0,3}\s{1,3}(?:die\s{1,3})?(?:gesetzliche\s{1,3})?(?:mwst|umsatzsteuer|mehrwertsteuer)|19\s?ustg|kleinunternehmer|keine umsatzsteuer/;

const SHIPPING_NOTICE =
    /versandkosten|lieferkosten|frachtkosten|zzgl\.?\s{0,3}versand|zuzuglich\s{0,3}versand|kostenlose[rn]? (?:versand|lieferung)|free shipping|shipping (?:costs?|is free|calculated|extra)|delivery costs?/;

const NET_PRICE =
    /(?:zzgl|zuzuglich|plus|exkl|exklusive|excl|excluding)\.?\s{0,3}(?:gesetzl[a-z]{0,8}\.?\s{0,3})?(?:\d{1,2}(?:[.,]\d{1,2})?\s?%\s{0,3})?(?:mwst|ust|umsatzsteuer|mehrwertsteuer|vat)|nettopreis|netto-preis|net price/;

/** A quantity in the title: `500 g`, `1,5 l`, `250 ml`. Length is left out: a `5 m` in a title is as often a size. */
const QUANTITY = /\b\d{1,6}(?:[.,]\d{1,3})?\s?(?:kg|g|ml|cl|l|liter|litre|gramm|kilogramm|qm|m2|m²)\b/;

/** A unit price: `25,80 € / kg`, `je 1 l`, `pro 100 g`, `Grundpreis`. */
const UNIT_PRICE =
    /(?:€|eur)\s{0,3}\/\s{0,3}(?:\d{1,4}\s{0,3})?(?:kg|[gl]|ml|m|qm|m2|m²)\b|\b(?:je|pro|per)\s{0,3}(?:1\s{0,3})?(?:\d{1,4}\s{0,3})?(?:kg|[gl]|ml|m|qm)\b|grundpreis/;

/** A reduction signal in the text: `statt 19,90 €`, `UVP`, `-20 %`. A struck-through price is read from the markup. */
const REDUCTION_TEXT = /\bstatt\s{1,3}\d|\buvp\b|(?:^|\s)-\s?\d{1,2}\s?%|\d{1,2}\s?%\s{0,3}(?:rabatt|reduziert|off|sparen)/;

const STRUCK_PRICE = /<(del|s|strike)\b[^>]{0,200}>[^<]{0,80}\d[^<]{0,80}<\/\1>/i;

/** The statement of the lowest price of the last 30 days. */
const LOWEST_PRICE =
    /niedrigste[rn]?\s+(?:gesamt)?preis.{0,60}30 tage|30[- ]tage[- ]?(?:best|tiefst|niedrigst)preis|lowest price.{0,60}30 days|30 days.{0,60}lowest price/;

/** The first sentence of the statutory information on the withdrawal, under its heading. */
const HEADED_INFORMATION = /widerrufsbelehrung.{0,200}(?:binnen|innerhalb von) (?:vierzehn|14) tagen/;

const DELIVERY_TIME =
    /lieferzeit|lieferfrist|lieferdauer|versanddauer|liefertermin|voraussichtliche[rn]? (?:lieferung|versand)|lieferung innerhalb|versand innerhalb|werktage|arbeitstage|delivery time|delivery within|estimated delivery|ships? within|dispatch(?:ed)? within|sofort lieferbar|sofort versandbereit|(?:innerhalb|binnen)(?: von)?(?: ca\.?)? \d[\d,.–-]{0,6} (?:stunden|tagen)[^.]{0,40}(?:verschickt|versendet|versandt|geliefert|zugestellt)/;

const TERMS_TEXT = /allgemeine geschaftsbedingungen|\bagb\b|terms and conditions|terms of (?:service|sale)/;

/** Payment methods named near the start of the checkout. */
const PAYMENT_METHODS =
    /zahlungsart|zahlungsmethode|zahlungsmittel|bezahlart|bezahlmethode|zahlungsweise|payment method|accepted payment|paypal|kreditkarte|lastschrift|vorkasse|\brechnung\b/;

/** Delivery restrictions, or the statement that there are none, near the start of the checkout. */
const DELIVERY_AREA =
    /liefergebiet|lieferlander|versandlander|lieferung nur (?:nach|in)\b|versand nur (?:nach|in)\b|wir (?:liefern|versenden) (?:nur )?(?:nach|in|innerhalb)\b|lieferung ins ausland|versand ins ausland|lieferbeschrankung|delivery (?:area|countries)|ships? only to\b|we (?:only )?ship to\b/;

/** The label that carries the statute's own words. */
const ORDER_BUTTON_WORDS = "zahlungspflichtig bestellen";
const WITHDRAWAL_FUNCTION_WORDS = "vertrag widerrufen";
const WITHDRAWAL_CONFIRM_WORDS = "widerruf bestatigen";
const CANCELLATION_BUTTON_WORDS = "vertrage hier kundigen";
const CANCELLATION_CONFIRM_WORDS = "jetzt kundigen";

/** Labels the research note names to flag for review on the order button. Folded, as `labelKey` gives them. Other labels are a question. */
const VAGUE_ORDER_LABELS: ReadonlySet<string> = new Set(["bestellen", "jetzt kaufen", "weiter"]);

/** A button that may be the last order step. */
const ORDER_LIKE =
    /bestell|kaufen|kostenpflichtig|zahlungspflichtig|jetzt zahlen|\bbezahlen\b|abschlies{1,2}en|absenden|\bweiter\b|\border\b|\bcontinue\b|\bbuy\b|\bpay\b|place order/;

/** A button that is none of those although a word matches. */
const NOT_ORDER = /weiter einkaufen|continue shopping|zuruck|\bback\b|gutschein|coupon/;

export {
    ADD_TO_CART,
    CANCELLATION_BUTTON_WORDS,
    CANCELLATION_CONFIRM_WORDS,
    CANCELLATION_WORD,
    CART_PATH,
    CART_TEXT,
    CONSENT_WORDS,
    DELIVERY_AREA,
    DELIVERY_TIME,
    HEADED_INFORMATION,
    LOWEST_PRICE,
    MODEL_FORM,
    NET_PRICE,
    NEWSLETTER_CONTEXT,
    NOT_ORDER,
    ORDER_BUTTON_WORDS,
    ORDER_LIKE,
    PAYMENT_METHODS,
    PRICE,
    PRIVACY_PATH,
    PRODUCT_PATH,
    QUANTITY,
    REDUCTION_TEXT,
    RETURN_COSTS,
    SHIPPING_NOTICE,
    SHOP_SYSTEM,
    STATE_CHANGING,
    STRUCK_PRICE,
    SUBSCRIPTION,
    TERMS_TEXT,
    UNIT_PRICE,
    VAGUE_ORDER_LABELS,
    VAT_NOTICE,
    WITHDRAWAL_CONFIRM_WORDS,
    WITHDRAWAL_FUNCTION_WORDS,
    WITHDRAWAL_INFO_LABEL,
    WITHDRAWAL_MENTION,
    WITHDRAWAL_PERIOD,
    WITHDRAWAL_WORD,
};
