import { diffLines } from "diff";
import { describe, expect, it, vi } from "vitest";

import type { ChangeSettings } from "../../lunora/lib/change-watch";
import { cleanIgnore, DEFAULT_SETTINGS, differsFromBoth, diffParts, factChange, lineDiff, MAX_DIFF_LINES, MAX_EDIT, MAX_PATTERN_LENGTH, MAX_PATTERNS, MAX_STATES, pushState, settingsOf, textChange, withoutIgnored } from "../../lunora/lib/change-watch";

// The real diff, watched: a test below asks what bound it was given.
vi.mock("diff", async (importOriginal) => {
    const original = await importOriginal<typeof import("diff")>();

    return { ...original, diffLines: vi.fn(original.diffLines) };
});

const settings = (over: Partial<ChangeSettings> = {}): ChangeSettings => ({ ...DEFAULT_SETTINGS, ...over });

describe("the anti-flap rule", () => {
    it("is no change for a value seen for the first time", () => {
        expect(differsFromBoth([], "a")).toBe(false);
    });

    it("is a change for a value that differs from the one value there is", () => {
        expect(differsFromBoth(["a"], "b")).toBe(true);
        expect(differsFromBoth(["a"], "a")).toBe(false);
    });

    it("is no change for a value that is one of the last two, so a flapping page is told once", () => {
        // A, then B (told), then A again, then B again.
        expect(differsFromBoth(["a"], "b")).toBe(true);
        expect(differsFromBoth(["b", "a"], "a")).toBe(false);
        expect(differsFromBoth(["a", "b", "a"], "b")).toBe(false);
    });

    it("is a change for a value that is none of the last two, whatever came before them", () => {
        expect(differsFromBoth(["c", "b", "a"], "a")).toBe(true);
    });

    it("keeps the newest three states", () => {
        let states: { value: string }[] = [];

        for (const value of ["a", "b", "c", "d", "e"]) {
            states = pushState(states, { value });
        }

        expect(states.map((state) => state.value)).toStrictEqual(["e", "d", "c"]);
        expect(states).toHaveLength(MAX_STATES);
    });
});

describe("what each fact counts as a change", () => {
    it("status: a page that answered 200 and now answers 404 or 500", () => {
        expect(factChange("status", ["200", "200"], "404")).toMatchObject({ after: "404", before: "200", kind: "status" });
        expect(factChange("status", ["200"], "503")).toMatchObject({ kind: "status" });
    });

    it("status: not a page that was already failing, not a recovery, not a redirect", () => {
        expect(factChange("status", ["404", "200"], "500")).toBeUndefined();
        expect(factChange("status", ["404"], "200")).toBeUndefined();
        expect(factChange("status", ["200"], "301")).toBeUndefined();
        expect(factChange("status", ["404", "200"], "404")).toBeUndefined();
    });

    it("title: removed or changed, not added", () => {
        expect(factChange("title", ["Start", "Start"], "")).toMatchObject({ after: "", before: "Start", kind: "title" });
        expect(factChange("title", ["Start"], "Neu")).toMatchObject({ after: "Neu", before: "Start" });
        expect(factChange("title", [""], "Start")).toBeUndefined();
        expect(factChange("title", ["Start"], "Start")).toBeUndefined();
    });

    it("noindex: a page that could be indexed and now says noindex, in the meta tag or the header alike", () => {
        expect(factChange("noindex", ["follow", "follow"], "follow,noindex")).toMatchObject({ after: "follow,noindex", before: "follow", kind: "noindex" });
        expect(factChange("noindex", [""], "noindex")).toMatchObject({ kind: "noindex" });
    });

    it("noindex: not a page that already had it, not one that lost it, not other directives", () => {
        expect(factChange("noindex", ["noindex"], "noarchive,noindex")).toBeUndefined();
        expect(factChange("noindex", ["noindex"], "")).toBeUndefined();
        expect(factChange("noindex", [""], "nofollow")).toBeUndefined();
        // noindex, then gone, then back: the value before the last is the same, so it is flapping.
        expect(factChange("noindex", ["", "noindex"], "noindex")).toBeUndefined();
    });

    it("canonical: moved to another address, or removed; not added", () => {
        expect(factChange("canonical", ["https://a.test/x"], "https://a.test/y")).toMatchObject({ after: "https://a.test/y", before: "https://a.test/x", kind: "canonical" });
        expect(factChange("canonical", ["https://a.test/x"], "")).toMatchObject({ after: "", kind: "canonical" });
        expect(factChange("canonical", [""], "https://a.test/x")).toBeUndefined();
        expect(factChange("canonical", ["https://a.test/x"], "https://a.test/x")).toBeUndefined();
    });

    it("tracking: a vendor removed, and a vendor added", () => {
        expect(factChange("tracking", ["Google Analytics\nGoogle Tag Manager"], "Google Tag Manager")).toMatchObject({ added: [], kind: "tracking", removed: ["Google Analytics"] });
        expect(factChange("tracking", ["Google Tag Manager"], "Google Tag Manager\nMeta")).toMatchObject({ added: ["Meta"], removed: [] });
        expect(factChange("tracking", ["Google Tag Manager"], "Google Tag Manager")).toBeUndefined();
    });
});

describe("the ignore patterns", () => {
    it("drops the built-in date lines and session identifiers", () => {
        const lines = ["Datenschutz", "Stand: 3. Dezember 2026", "Zuletzt aktualisiert am 1.12.2026", "Last updated: today", "Link: https://x.test/?PHPSESSID=abc123", "Wir speichern nichts."];

        expect(withoutIgnored(lines, [])).toStrictEqual(["Datenschutz", "Wir speichern nichts."]);
    });

    it("does not drop a long sentence of the text that happens to mention a built-in phrase", () => {
        const sentence = "Die Informationen auf dieser Seite wurden zuletzt aktualisiert, nachdem wir unsere Verarbeitungstätigkeiten, die Auftragsverarbeiter und die Speicherfristen überprüft haben.";

        expect(withoutIgnored([sentence], [])).toStrictEqual([sentence]);
    });

    it("takes a pattern as a substring, case-insensitively", () => {
        expect(withoutIgnored(["Cookie-Liste: _ga_ABC", "Wir speichern nichts.", "Der Cookie _GA_xyz läuft ab"], ["_ga_"])).toStrictEqual(["Wir speichern nichts."]);
    });

    it("takes a pattern with a leading ^ as a line prefix and nothing else", () => {
        expect(withoutIgnored(["Kontakt: a@b.de", "Antworten Sie an Kontakt: a@b.de"], ["^Kontakt:"])).toStrictEqual(["Antworten Sie an Kontakt: a@b.de"]);
    });

    it("never takes a pattern as a regular expression", () => {
        // As an expression `.*` would match everything and `a+` would match a run of a's; as a substring it matches only itself.
        expect(withoutIgnored(["Wir speichern nichts.", "aaa", "a+"], [".*", "a+"])).toStrictEqual(["Wir speichern nichts.", "aaa"]);
    });

    it("refuses an empty pattern, one that is only whitespace or a bare ^, one that is too long, and more than twenty", () => {
        expect(() => cleanIgnore([""])).toThrow(/must not be empty/);
        expect(() => cleanIgnore(["   "])).toThrow(/must not be empty/);
        expect(() => cleanIgnore(["^"])).toThrow(/must not be empty/);
        expect(() => cleanIgnore(["x".repeat(MAX_PATTERN_LENGTH + 1)])).toThrow(/at most 200/);
        expect(() => cleanIgnore(Array.from({ length: MAX_PATTERNS + 1 }, (_, index) => `p${index}`))).toThrow(/at most 20/);
        expect(() => cleanIgnore(["a\nb"])).toThrow(/control/);
    });

    it("accepts twenty patterns of two hundred characters, trimmed and without repeats", () => {
        const full = Array.from({ length: MAX_PATTERNS }, (_, index) => `${index}`.padEnd(MAX_PATTERN_LENGTH, "x"));

        expect(cleanIgnore(full)).toHaveLength(MAX_PATTERNS);
        expect(cleanIgnore(["  Stand  ", "stand", "^Kontakt"])).toStrictEqual(["Stand", "^Kontakt"]);
    });

    it("takes a hostile site's text without cost: a pattern is tested once per line", () => {
        const lines = Array.from({ length: 2000 }, (_, index) => `${"a".repeat(590)}${index}`);
        const started = performance.now();

        withoutIgnored(lines, Array.from({ length: 20 }, () => "a".repeat(199)));

        expect(performance.now() - started).toBeLessThan(500);
    });
});

describe("a text change", () => {
    const old = ["Datenschutz", "Wir speichern nichts.", "Stand: 1.12.2026"];

    it("is the lines added and removed, in order, the date line left out", () => {
        const change = textChange("privacy", [old], ["Datenschutz", "Wir speichern Ihre IP.", "Stand: 5.12.2026"], settings());

        expect(change).toMatchObject({ added: ["Wir speichern Ihre IP."], addedCount: 1, kind: "privacy", removed: ["Wir speichern nichts."], removedCount: 1 });
    });

    it("is none for a text that only changed its date, and none for a first sight", () => {
        expect(textChange("privacy", [old], ["Datenschutz", "Wir speichern nichts.", "Stand: 5.12.2026"], settings())).toBeUndefined();
        expect(textChange("privacy", [], old, settings())).toBeUndefined();
    });

    it("is none for a text that is one of the last two, however it came there", () => {
        const other = ["Datenschutz", "Anders."];

        expect(textChange("privacy", [other, old], old, settings())).toBeUndefined();
        expect(textChange("privacy", [other, old], other, settings())).toBeUndefined();
        expect(textChange("privacy", [other, old, ["Wieder anders."]], old, settings())).toBeUndefined();
    });

    it("is none for a pattern of the owner's that takes the changed line out", () => {
        expect(textChange("privacy", [old], ["Datenschutz", "Wir speichern nichts.", "Cookie-Liste: _ga_X"], settings())).toMatchObject({ added: ["Cookie-Liste: _ga_X"] });
        expect(textChange("privacy", [old], ["Datenschutz", "Wir speichern nichts.", "Cookie-Liste: _ga_X"], settings({ ignore: ["^Cookie-Liste"] }))).toBeUndefined();
    });

    it("with additions only, is a change only when a line was added", () => {
        const onlyAdditions = settings({ privacy: "additions" });

        expect(textChange("privacy", [old], [...old, "Neu."], onlyAdditions)).toMatchObject({ addedCount: 1, removedCount: 0 });
        expect(textChange("privacy", [old], ["Datenschutz"], onlyAdditions)).toBeUndefined();
        // A line replaced by another is an addition too.
        expect(textChange("privacy", [old], ["Datenschutz", "Etwas anderes."], onlyAdditions)).toMatchObject({ addedCount: 1, removedCount: 1 });
    });

    it("with removals only, is a change only when a line was removed", () => {
        const onlyRemovals = settings({ privacy: "removals" });

        expect(textChange("privacy", [old], ["Datenschutz"], onlyRemovals)).toMatchObject({ addedCount: 0, removedCount: 1 });
        expect(textChange("privacy", [old], [...old, "Neu."], onlyRemovals)).toBeUndefined();
    });

    it("keeps its own mode per text, and is none for a text that is off", () => {
        const mixed = settings({ imprint: "off", privacy: "additions" });

        expect(textChange("imprint", [old], ["Anders"], mixed)).toBeUndefined();
        expect(textChange("privacy", [old], ["Datenschutz"], mixed)).toBeUndefined();
    });

    it("keeps at most fifty lines of each, and counts them all", () => {
        const many = Array.from({ length: 80 }, (_, index) => `Zeile ${index} ${"x".repeat(400)}`);
        const change = textChange("imprint", [["Impressum"]], ["Impressum", ...many], settings());

        expect(change?.added).toHaveLength(MAX_DIFF_LINES);
        expect(change?.addedCount).toBe(80);
        expect(change?.added[0]?.length).toBeLessThanOrEqual(300);
    });

    it("stops looking for what two texts share once they differ by more than MAX_EDIT lines, and takes a text that was replaced as a whole", () => {
        // 2001 lines against 2001 other lines differ by 4002 lines: more than the bound, so the diff gives up on a common part.
        const before = Array.from({ length: MAX_EDIT / 2 + 1 }, (_, index) => `alt ${index}`);
        const after = Array.from({ length: MAX_EDIT / 2 + 1 }, (_, index) => `neu ${index}`);

        vi.mocked(diffLines).mockClear();

        const diff = lineDiff(before, after);

        // The bound on the work is what the library is told, so that is what is asserted instead of a time.
        expect(vi.mocked(diffLines).mock.calls).toHaveLength(1);
        expect(vi.mocked(diffLines).mock.calls[0]?.[2]).toStrictEqual({ maxEditLength: MAX_EDIT });
        expect(diff.added).toStrictEqual(after);
        expect(diff.removed).toStrictEqual(before);
        expect(diffParts(before, after)).toStrictEqual([
            { lines: before, state: "removed" },
            { lines: after, state: "added" },
        ]);
    }, 30_000);
});

describe("the diff", () => {
    it("tells what stayed, what went and what came, in order", () => {
        expect(diffParts(["a", "b", "c"], ["a", "x", "c"])).toStrictEqual([
            { lines: ["a"], state: "same" },
            { lines: ["b"], state: "removed" },
            { lines: ["x"], state: "added" },
            { lines: ["c"], state: "same" },
        ]);
    });
});

describe("the settings of a site", () => {
    it("watch everything when the site has set nothing, and take what it set over the rest", () => {
        expect(settingsOf({})).toStrictEqual(DEFAULT_SETTINGS);
        expect(settingsOf({ changeWatch: { title: false } })).toMatchObject({ imprint: "any", noindex: true, title: false });
    });
});
