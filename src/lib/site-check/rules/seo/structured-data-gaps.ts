import { TYPE_REQUIREMENTS } from "@/lib/site-check/data/structured-data-types";
import { plain } from "@/lib/site-check/scan/hreflang";
import type { StructuredData, StructuredNode } from "@/lib/site-check/scan/structured-data";
import { allNodes, valuesAt } from "@/lib/site-check/scan/structured-data";

/**
 * What a page's structured data lacks, by the required properties Google documents for each type
 * (`data/structured-data-types.ts`). Only types the table knows are judged; any other type passes. Shared by the rule that
 * reports gaps and the rule that says all is well, so the two cannot disagree.
 */

interface Gap {
    /** The required properties that are missing, in the table's spelling (`review/aggregateRating/offers`). */
    missing: string[];
    severity: "low" | "medium";
    type: string;
}

const isNode = (value: StructuredNode | string): value is StructuredNode => typeof value !== "string";

const hasValue = (node: StructuredNode, entry: string): boolean => entry.split("|").some((path) => valuesAt(node, path).length > 0);

const labelOf = (entry: string): string => entry.replaceAll("|", "/");

/** The breadcrumb's items: two at least, each with a position and a name, and each but the last with an item (Google, breadcrumb). */
const breadcrumbGaps = (node: StructuredNode): string[] => {
    const items = valuesAt(node, "itemListElement").filter((value) => isNode(value));
    const missing = new Set<string>();

    if (items.length === 1) {
        missing.add("itemListElement (2+)");
    }

    for (const [index, item] of items.entries()) {
        if (valuesAt(item, "position").length === 0) {
            missing.add("itemListElement.position");
        }

        if (!hasValue(item, "name|item.name")) {
            missing.add("itemListElement.name");
        }

        if (index < items.length - 1 && valuesAt(item, "item").length === 0) {
            missing.add("itemListElement.item");
        }
    }

    return [...missing];
};

/** The nodes a requirement is judged on: the page's nodes of its types, or the offers of the page's products. */
const nodesFor = (nodes: StructuredNode[], types: string[], scope: string): StructuredNode[] => {
    const wanted = new Set(types);

    if (scope === "in-product") {
        return nodes
            .filter((node) => node.types.includes("Product"))
            .flatMap((product) => valuesAt(product, "offers").filter((value) => isNode(value)))
            .filter((offer) => !offer.isReference && offer.types.some((type) => wanted.has(type)));
    }

    return nodes.filter((node) => !node.isReference && node.types.some((type) => wanted.has(type)));
};

/** The gaps in a page's structured data. `isStartPage` turns on the requirements Google sets for the home page only. */
const gapsOf = (data: StructuredData, isStartPage: boolean): Gap[] => {
    const nodes = allNodes(data);
    const gaps = new Map<string, Gap>();

    for (const requirement of TYPE_REQUIREMENTS) {
        if (!isStartPage && requirement.scope === "start-page") {
            continue;
        }

        for (const node of nodesFor(nodes, requirement.types, requirement.scope)) {
            const type = requirement.types.find((candidate) => node.types.includes(candidate)) ?? "";
            const missing = [
                ...requirement.required.filter((entry) => !hasValue(node, entry)).map((entry) => labelOf(entry)),
                ...(requirement.types.includes("BreadcrumbList") ? breadcrumbGaps(node) : []),
            ];
            const earlier = gaps.get(type);

            if (missing.length > 0) {
                gaps.set(type, { missing: [...new Set([...(earlier?.missing ?? []), ...missing])], severity: requirement.severity, type });
            }
        }
    }

    // eslint-disable-next-line unicorn/prefer-iterator-to-array -- the lib target has no Iterator helpers
    return [...gaps.values()];
};

/** The types of the table that the page's structured data carries, without the offers that only count inside a product. */
const knownTypesOf = (data: StructuredData): string[] => {
    const known = new Set(TYPE_REQUIREMENTS.filter((requirement) => requirement.scope !== "in-product").flatMap((requirement) => requirement.types));

    return [...new Set(allNodes(data).flatMap((node) => node.types.filter((type) => known.has(type))))];
};

/** The gaps as text for a message: `Product: name, review/aggregateRating/offers | LocalBusiness: address`. Plain text, never a code span. */
const gapText = (gaps: Gap[]): string => plain(gaps.map((gap) => `${gap.type}: ${gap.missing.join(", ")}`).join(" | "));

export type { Gap };
export { gapsOf, gapText, knownTypesOf };
