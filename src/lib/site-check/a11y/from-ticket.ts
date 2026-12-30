import { missingAccessibilityScan } from "@/lib/site-check/a11y/page";
import { openAccessibilityTicket } from "@/lib/site-check/a11y/ticket";
import { scanFromTicket } from "@/lib/site-check/ticket";

/** The accessibility scan the rules read, from the ticket a visitor's page sends back (`consentCaptureFromTickets` is the counterpart for the consent states). */
const accessibilityScanFromTicket = scanFromTicket({ key: "accessibility", missing: missingAccessibilityScan, open: openAccessibilityTicket });

export default accessibilityScanFromTicket;
