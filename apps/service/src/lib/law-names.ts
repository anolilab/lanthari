import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import type { Law } from "~/lib/rule-counts";

export const LAW_NAME: Record<Law, MessageDescriptor> = {
    "ai-act": msg`KI-Verordnung`,
    "bfsg-wcag": msg`BFSG und WCAG`,
    "bgb-pangv": msg`BGB und PAngV`,
    ddg: msg`DDG`,
    dsgvo: msg`DSGVO`,
    other: msg`Weitere Vorschriften`,
    tdddg: msg`TDDDG`,
};

/** The law as the end of "davon 15 …" ("zum TDDDG"), because the German article changes with the word. */
export const LAW_PHRASE: Record<Law, MessageDescriptor> = {
    "ai-act": msg`zur KI-Verordnung`,
    "bfsg-wcag": msg`zum BFSG und zur WCAG`,
    "bgb-pangv": msg`zum BGB und zur PAngV`,
    ddg: msg`zum DDG`,
    dsgvo: msg`zur DSGVO`,
    other: msg`zu weiteren Vorschriften`,
    tdddg: msg`zum TDDDG`,
};
