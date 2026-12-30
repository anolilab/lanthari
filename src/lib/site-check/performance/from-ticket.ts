import missingPerformanceScan from "@/lib/site-check/performance/page";
import { openPerformanceTicket } from "@/lib/site-check/performance/ticket";
import { scanFromTicket } from "@/lib/site-check/ticket";

/** The page speed measurement the rules read, from the ticket a visitor's page sends back (`accessibilityScanFromTicket` is the counterpart for the accessibility scan). */
const performanceScanFromTicket = scanFromTicket({ key: "performance", missing: missingPerformanceScan, open: openPerformanceTicket });

export default performanceScanFromTicket;
