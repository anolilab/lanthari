/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { parseHtml } from "@/lib/site-check/scan/html";
import type { StructuredNode } from "@/lib/site-check/scan/structured-data";
import { allNodes, valuesAt } from "@/lib/site-check/scan/structured-data";

const ld = (json: string): string => `<html><head><script type="application/ld+json">${json}</script></head><body></body></html>`;

const dataOf = (html: string) => parseHtml(html).structuredData;

const first = (nodes: StructuredNode[]): StructuredNode => nodes[0] ?? { isReference: false, properties: new Map(), source: "json-ld", types: [] };

const names = (nodes: StructuredNode[]): string[] => nodes.map((node) => node.types.join("+"));

describe("structured data", () => {
    it("reads JSON-LD with any spelling of the vocabulary and keeps graph members apart", () => {
        const data = dataOf(
            ld(
                '{"@context":"https://schema.org","@graph":[{"@type":"schema:Organization","https://schema.org/name":"A","sameAs":["x","y"]},{"@type":["WebSite","Thing"],"url":"https://a.test"}]}',
            ),
        );

        expect(names(data.nodes)).toStrictEqual(["Organization", "WebSite+Thing"]);
        expect(valuesAt(first(data.nodes), "name")).toStrictEqual(["A"]);
        expect(valuesAt(first(data.nodes), "sameAs")).toStrictEqual(["x", "y"]);
        expect(data.invalidBlocks + data.untyped).toBe(0);
    });

    it("counts a block that is not JSON, and an entry with properties but no type", () => {
        expect(dataOf(ld("{not json")).invalidBlocks).toBe(1);
        expect(dataOf(ld('{"@context":"https://schema.org","name":"A"}')).untyped).toBe(1);
        expect(dataOf(ld('"just a string"')).untyped).toBe(1);
    });

    it("accepts a graph wrapper, an entry that only names another by its id, and a context-only block", () => {
        const data = dataOf(ld('{"@context":"https://schema.org","@graph":[{"@id":"#a"},{"@type":"Product","name":"P","offers":{"@id":"#o"}}]}'));

        expect(data.untyped).toBe(0);
        expect(names(data.nodes)).toStrictEqual(["Product"]);
        expect(dataOf(ld('{"@context":"https://schema.org"}')).untyped).toBe(0);
    });

    it("reads a nested value and a value written with @value", () => {
        const [product] = dataOf(ld('{"@type":"Product","name":{"@value":"P"},"offers":{"@type":"Offer","priceSpecification":{"price":"1"}}}')).nodes;

        expect(valuesAt(first(product === undefined ? [] : [product]), "name")).toStrictEqual(["P"]);
        expect(valuesAt(first(product === undefined ? [] : [product]), "offers.priceSpecification.price")).toStrictEqual(["1"]);
        expect(names(allNodes(dataOf(ld('{"@type":"Product","offers":{"@type":"Offer","price":1}}'))))).toStrictEqual(["Product", "Offer"]);
    });

    it("stops at the depth limit instead of following a deep tree", () => {
        const deep = `${'{"@type":"Thing","x":'.repeat(40)}1${"}".repeat(40)}`;

        expect(allNodes(dataOf(ld(deep))).length).toBeLessThanOrEqual(10);
    });

    it("reads Microdata: types, properties by element, nested items", () => {
        const html = `<div itemscope itemtype="https://schema.org/Product"><span itemprop="name"> Schuh </span><meta itemprop="sku" content="42"><link itemprop="url" href="/p"><div itemprop="offers" itemscope itemtype="https://schema.org/Offer"><span itemprop="price">19</span><meta itemprop="priceCurrency" content="EUR"></div></div>`;
        const data = dataOf(html);
        const [product] = data.nodes;

        expect(names(data.nodes)).toStrictEqual(["Product"]);
        expect(valuesAt(first(product === undefined ? [] : [product]), "name")).toStrictEqual(["Schuh"]);
        expect(valuesAt(first(product === undefined ? [] : [product]), "sku")).toStrictEqual(["42"]);
        expect(valuesAt(first(product === undefined ? [] : [product]), "url")).toStrictEqual(["/p"]);
        expect(valuesAt(first(product === undefined ? [] : [product]), "offers.price")).toStrictEqual(["19"]);
        expect(valuesAt(first(product === undefined ? [] : [product]), "offers.priceCurrency")).toStrictEqual(["EUR"]);
    });

    it("closes an element that has no end tag with the end tag of its parent", () => {
        const html = `<ul itemscope itemtype="https://schema.org/BreadcrumbList"><li itemprop="itemListElement" itemscope itemtype="https://schema.org/ListItem"><span itemprop="name">A<li itemprop="itemListElement" itemscope itemtype="https://schema.org/ListItem"><span itemprop="name">B</ul>`;
        const [list] = dataOf(html).nodes;

        expect(valuesAt(first(list === undefined ? [] : [list]), "itemListElement")).toHaveLength(2);
    });

    it("leaves Microdata out when an item never closes, so a half-read item is not judged", () => {
        const data = dataOf(`<div itemscope itemtype="https://schema.org/Product"><span itemprop="name">P`);

        expect(data.nodes).toStrictEqual([]);
        expect(data.isMicrodataReliable).toBe(false);
    });

    it("ignores a property outside any item, and an item without a type is not reported as faulty", () => {
        const data = dataOf('<span itemprop="name">x</span><div itemscope><span itemprop="name">y</span></div>');

        expect(data.untyped).toBe(0);
        expect(data.nodes.every((node) => node.types.length === 0)).toBe(true);
    });

    it("keeps at most 100 values of one property", () => {
        const items = Array.from({ length: 500 }, (_value, index) => `"v${String(index)}"`).join(",");
        const [node] = dataOf(ld(`{"@type":"Thing","sameAs":[${items}]}`)).nodes;

        expect(valuesAt(first(node === undefined ? [] : [node]), "sameAs")).toHaveLength(100);
    });

    it("reads at most as much text for a property as it keeps, however much follows", () => {
        const html = `<div itemscope itemtype="https://schema.org/Product"><span itemprop="name">${"x ".repeat(50_000)}</span></div>`;
        const [product] = dataOf(html).nodes;
        const [name] = valuesAt(first(product === undefined ? [] : [product]), "name");

        expect(typeof name === "string" ? name.length : 0).toBeLessThanOrEqual(500);
    });
});
