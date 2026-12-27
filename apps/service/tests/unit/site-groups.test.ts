import { describe, expect, it } from "vitest";

import type { AttentionItem } from "../../src/lib/attention";
import { groupSites } from "../../src/lib/site-groups";
import type { SiteRow } from "../../src/lib/site-row";

/** The overview's list: what needs attention leads, and with clients the list is cut into one block per client. */

const row = (id: string, client = ""): SiteRow => ({ address: `${id}.example`, client, clientKey: client, id, name: id, verified: true });
const item = (siteId: string, kind: AttentionItem["kind"] = "high"): AttentionItem => ({
    action: { label: "ansehen", siteId },
    detail: "",
    kind,
    site: siteId,
});

describe("without clients", () => {
    it("has a block for what needs attention and one for the rest", () => {
        const groups = groupSites([row("a"), row("b"), row("c")], [item("c")]);

        expect(groups.map((group) => [group.kind, group.rows.map((entry) => entry.row.id)])).toStrictEqual([
            ["attention", ["c"]],
            ["fine", ["a", "b"]],
        ]);
    });

    it("leaves out an empty block", () => {
        expect(groupSites([row("a")], []).map((group) => group.kind)).toStrictEqual(["fine"]);
        expect(groupSites([row("a")], [item("a")]).map((group) => group.kind)).toStrictEqual(["attention"]);
    });

    it("hands the attention item to its row, in the order the items come in", () => {
        const [group] = groupSites([row("a"), row("b")], [item("b", "partial"), item("a")]);

        expect(group?.rows.map((entry) => [entry.row.id, entry.attention?.kind])).toStrictEqual([
            ["b", "partial"],
            ["a", "high"],
        ]);
    });
});

describe("with clients", () => {
    const rows = [row("a", "Kunde A"), row("b", "Kunde B"), row("c", "Kunde C"), row("d"), row("e", "Kunde B")];

    it("has one block per client, the ones with something to do first, in the order the sites come", () => {
        const groups = groupSites(rows, [item("c"), item("e")]);

        expect(groups.map((group) => [group.client, group.rows.map((entry) => entry.row.id)])).toStrictEqual([
            ["Kunde C", ["c"]],
            ["Kunde B", ["e", "b"]],
            ["Kunde A", ["a"]],
            [undefined, ["d"]],
        ]);
        expect(groups.every((group) => group.kind === "client")).toBe(true);
    });

    it("counts a client's sites, not only the listed ones", () => {
        const groups = groupSites(rows, [], 2);

        expect(groups.map((group) => [group.client, group.rows.length, group.total])).toStrictEqual([
            ["Kunde A", 1, 1],
            ["Kunde B", 1, 2],
        ]);
    });
});

describe("a site without a client", () => {
    it("is a block of its own, placed by what it needs like any client", () => {
        const groups = groupSites([row("a", "Kunde A"), row("d")], [item("d")]);

        expect(groups.map((group) => [group.client, group.rows.map((entry) => entry.row.id)])).toStrictEqual([
            [undefined, ["d"]],
            ["Kunde A", ["a"]],
        ]);
    });
});

describe("the limit", () => {
    const many = Array.from({ length: 20 }, (_, index) => row(`s${index}`));

    it("lists the first sites up to the limit", () => {
        expect(groupSites(many, [], 5).flatMap((group) => group.rows)).toHaveLength(5);
    });

    it("lists every site that needs attention, even past the limit", () => {
        const listed = groupSites(many, [item("s19"), item("s18"), item("s17")], 2).flatMap((group) => group.rows.map((entry) => entry.row.id));

        expect(listed).toStrictEqual(["s19", "s18", "s17"]);
    });

    it("ignores an attention item whose site is not in the list", () => {
        expect(groupSites([row("a")], [item("gone")]).flatMap((group) => group.rows.map((entry) => entry.row.id))).toStrictEqual(["a"]);
    });
});

describe("with clients from the table", () => {
    it("groups by the client's id, so two spellings of a name cannot split a client, and carries the id for the link", () => {
        const withKey = (id: string, client: string, clientKey: string): SiteRow => ({ ...row(id, client), clientKey });
        const groups = groupSites([withKey("a", "Kunde A", "k1"), withKey("b", "kunde a", "k1"), withKey("c", "Kunde B", "k2"), row("d")], []);

        expect(groups.map((group) => [group.client, group.clientKey, group.rows.map((entry) => entry.row.id), group.total])).toStrictEqual([
            ["Kunde A", "k1", ["a", "b"], 2],
            ["Kunde B", "k2", ["c"], 1],
            [undefined, undefined, ["d"], 1],
        ]);
    });
});
