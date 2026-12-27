import { msg } from "@lingui/core/macro";
import { AccessibilityIcon, FileTextIcon, SearchIcon, ShieldCheckIcon, ShoppingCartIcon } from "lucide-react";

/**
 * The five groups of a report with their icon and name, in the order of the page. The hero links to each one and the section
 * "Was Lanthari prüft" has a card for each; both read this list, so a group is renamed or added in one place.
 */
export const CHECK_GROUPS = [
    { icon: ShieldCheckIcon, id: "consent", title: msg`Einwilligung` },
    { icon: FileTextIcon, id: "doc", title: msg`Impressum & Datenschutz` },
    { icon: AccessibilityIcon, id: "access", title: msg`Barrierefreiheit` },
    { icon: ShoppingCartIcon, id: "shop", title: msg`Shop-Pflichten` },
    { icon: SearchIcon, id: "search", title: msg`Suche & Technik` },
] as const;
