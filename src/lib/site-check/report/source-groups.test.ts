import { describe, expect, it } from "vitest";

import { groupSources } from "@/lib/site-check/report/source-groups";
import type { Basis } from "@/lib/site-check/types";

const GUIDANCE_URL = "https://example.test/guidance.pdf";

const sources: Basis[] = [
    { kind: "guidance", readOn: "2026-11-26", reference: "Guidance, Rz. 40", url: GUIDANCE_URL },
    { kind: "statute", readOn: "2026-11-27", reference: "Statute § 5", url: "https://example.test/statute" },
    { kind: "guidance", readOn: "2026-11-27", reference: "Guidance, Rz. 45", url: GUIDANCE_URL },
    { kind: "convention", reference: "Customary length" },
    { kind: "convention", reference: "Redirects take one step" },
];

describe("grouping the sources by address", () => {
    it("puts the references of one address into one row, in order, with the newest read date", () => {
        const [first] = groupSources(sources);

        expect(first).toMatchObject({ readOn: "2026-11-27", references: ["Guidance, Rz. 40", "Guidance, Rz. 45"], url: GUIDANCE_URL });
    });

    it("keeps a source without an address as a row of its own", () => {
        const groups = groupSources(sources);

        expect(groups.map((group) => group.references)).toStrictEqual([
            ["Guidance, Rz. 40", "Guidance, Rz. 45"],
            ["Statute § 5"],
            ["Customary length"],
            ["Redirects take one step"],
        ]);
    });

    it("loses no reference", () => {
        expect(groupSources(sources).flatMap((group) => group.references)).toHaveLength(sources.length);
    });
});
