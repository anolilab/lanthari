import { describe, expect, it } from "vitest";

import { MAX_BYTES, pageLines } from "@/lib/site-check/scan/page-text";

describe("pageLines", () => {
    it("ends a line at a block element and trims whitespace", () => {
        const { lines } = pageLines("<main><h1> Datenschutz </h1><p>Wir   verarbeiten\n Daten.</p><ul><li>Eins</li><li>Zwei</li></ul></main>");

        expect(lines).toStrictEqual(["Datenschutz", "Wir verarbeiten Daten.", "Eins", "Zwei"]);
    });

    it("leaves out the header, navigation, footer, side blocks, scripts and styles", () => {
        const { lines } = pageLines(
            "<header>Kopf</header><nav>Menü</nav><main><p>Der Text</p><script>var x = 1;</script><style>p{}</style><aside>Rand</aside></main><footer>© 2026</footer>",
        );

        expect(lines).toStrictEqual(["Der Text"]);
    });

    it("keeps the text after a nested left-out block", () => {
        const { lines } = pageLines("<nav><nav>innen</nav>noch Menü</nav><p>danach</p>");

        expect(lines).toStrictEqual(["danach"]);
    });

    it("drops empty and repeated lines and decodes entities", () => {
        const { lines } = pageLines("<p>A &amp; B</p><p></p><p>   </p><p>A &amp; B</p><p>C</p>");

        expect(lines).toStrictEqual(["A & B", "C"]);
    });

    it("cuts at a size and says so", () => {
        const long = Array.from({ length: 2000 }, (_, index) => `<p>${String(index).padStart(5, "0")} ${"x".repeat(300)}</p>`).join("");
        const { isCut, lines } = pageLines(long);
        const bytes = lines.reduce((sum, line) => sum + new TextEncoder().encode(line).length + 1, 0);

        expect(isCut).toBe(true);
        expect(bytes).toBeLessThanOrEqual(MAX_BYTES);
        expect(lines.length).toBeGreaterThan(100);
    });

    it("is empty for a page with no text of its own", () => {
        expect(pageLines("<nav>Menü</nav><script>1</script>")).toStrictEqual({ isCut: false, lines: [] });
    });
});
