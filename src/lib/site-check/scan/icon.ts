import type { PageResponse } from "@/lib/site-check/http-types";
import { linkHref, parsedBody } from "@/lib/site-check/scan/html";

/** True when the page names an icon in a `<link rel="icon">` (or `shortcut icon`) with an address, so no request for `/favicon.ico` is needed. */
const declaresIcon = (page: PageResponse): boolean => (linkHref(parsedBody(page), "icon") ?? "").trim() !== "";

export { declaresIcon };
