import * as z from "zod";

import type { ShopAnswers } from "@/lib/site-check/shop/types";

/**
 * The owner's answers as the server accepts them. The client's object is never trusted: it is parsed with this schema,
 * which rejects unknown keys and any value that is not one of the enum members of `ShopAnswers`. A missing answer is
 * `unknown`, the same as "not sure". This module imports no server code, so the page can use it too.
 */

const YES_NO = ["no", "unknown", "yes"] as const satisfies ReadonlyArray<ShopAnswers["concludesOnline"]>;

const AUDIENCES = ["both", "businesses", "consumers", "unknown"] as const satisfies ReadonlyArray<ShopAnswers["audience"]>;

const yesNoSchema = z.string().trim().pipe(z.enum(YES_NO)).optional();

const shopAnswersSchema = z.strictObject({
    audience: z.string().trim().pipe(z.enum(AUDIENCES)).optional(),
    concludesOnline: yesNoSchema,
    digitalContent: yesNoSchema,
    physicalGoods: yesNoSchema,
    reductions: yesNoSchema,
    services: yesNoSchema,
    subscription: yesNoSchema,
    unitPrices: yesNoSchema,
});

const UNKNOWN_ANSWERS: Readonly<ShopAnswers> = {
    audience: "unknown",
    concludesOnline: "unknown",
    digitalContent: "unknown",
    physicalGoods: "unknown",
    reductions: "unknown",
    services: "unknown",
    subscription: "unknown",
    unitPrices: "unknown",
};

/** The owner's answers as parsed: every one optional. */
type ShopAnswersInput = z.output<typeof shopAnswersSchema>;

/** The parsed answers with every missing one set to `unknown`. */
const withUnknownAnswers = (answers: ShopAnswersInput = {}): ShopAnswers => {
    return {
        audience: answers.audience ?? UNKNOWN_ANSWERS.audience,
        concludesOnline: answers.concludesOnline ?? UNKNOWN_ANSWERS.concludesOnline,
        digitalContent: answers.digitalContent ?? UNKNOWN_ANSWERS.digitalContent,
        physicalGoods: answers.physicalGoods ?? UNKNOWN_ANSWERS.physicalGoods,
        reductions: answers.reductions ?? UNKNOWN_ANSWERS.reductions,
        services: answers.services ?? UNKNOWN_ANSWERS.services,
        subscription: answers.subscription ?? UNKNOWN_ANSWERS.subscription,
        unitPrices: answers.unitPrices ?? UNKNOWN_ANSWERS.unitPrices,
    };
};

export type { ShopAnswersInput };
export { shopAnswersSchema, UNKNOWN_ANSWERS, withUnknownAnswers };
