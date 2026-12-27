import { OPERATOR_EMAIL } from "~/brand";

/** A mail to the operator, prefilled, to ask for a higher contact cap. */
export const askForMoreHref = (subject: string, body: string): string =>
    `mailto:${OPERATOR_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
