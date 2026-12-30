import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { buildEvidencePackage, sha256Hex } from "../../lunora/lib/evidence-package";
import { parseEvidenceFiles } from "../../lunora/lib/engine";
import { crc32, zipStore } from "../../lunora/lib/zip-store";

/** Reads a stored ZIP back: local headers, data and central directory, without trusting the writer's offsets. */
const readZip = (bytes: Uint8Array): Record<string, Uint8Array> => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = bytes.length - 22;

    while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06_05_4b_50) {
        eocd -= 1;
    }

    expect(eocd).toBeGreaterThanOrEqual(0);
    const count = view.getUint16(eocd + 10, true);
    const directoryOffset = view.getUint32(eocd + 16, true);
    const files: Record<string, Uint8Array> = {};
    let at = directoryOffset;

    for (let index = 0; index < count; index += 1) {
        expect(view.getUint32(at, true)).toBe(0x02_01_4b_50);
        const nameLength = view.getUint16(at + 28, true);
        const size = view.getUint32(at + 24, true);
        const localOffset = view.getUint32(at + 42, true);
        const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
        const localNameLength = view.getUint16(localOffset + 26, true);

        expect(view.getUint32(localOffset, true)).toBe(0x04_03_4b_50);
        files[name] = bytes.subarray(localOffset + 30 + localNameLength, localOffset + 30 + localNameLength + size);
        at += 46 + nameLength;
    }

    return files;
};

const sampleReport = JSON.stringify({
    counts: { high: 1, low: 0, medium: 0, ok: 0 },
    findings: [
        {
            anchor: "x",
            basis: [{ kind: "statute", reference: "DSGVO Art. 13" }],
            group: "legal-pages",
            id: "LE1",
            items: [],
            kind: "measured",
            needsLegalReview: true,
            observation: "Die Datenschutzerklärung nennt den Dienst nicht.",
            recommendation: "Den Dienst in die Datenschutzerklärung aufnehmen.",
            ruleId: "legal-privacy-service-not-named",
            severity: "high",
            state: "found",
            stepKey: "legal-notice",
            title: "Ein Dienst fehlt in der Datenschutzerklärung",
            urls: [],
        },
    ],
    fine: [],
    locale: "de",
    notTested: [],
    pagesChecked: 1,
    rulesAsOf: "2026-12-28",
    rulesVersion: 60,
    scannedOn: "2026-12-29",
    schemaVersion: 1,
    site: "example.test",
    sources: [],
    steps: [],
});

describe("zipStore", () => {
    it("writes stored files with matching CRCs and reads them back", () => {
        const bytes = zipStore([
            { bytes: new TextEncoder().encode("hello"), date: new Date("2026-12-29T10:00:00Z"), name: "a.txt" },
            { bytes: new Uint8Array([1, 2, 3]), date: new Date("2026-12-29T10:00:00Z"), name: "dir/b.bin" },
        ]);

        expect(crc32(new TextEncoder().encode("hello"))).toBe(0x36_10_a6_86);
        const files = readZip(bytes);

        expect(Object.keys(files).sort()).toStrictEqual(["a.txt", "dir/b.bin"]);
        expect(new TextDecoder().decode(files["a.txt"])).toBe("hello");
        expect([...(files["dir/b.bin"] ?? [])]).toStrictEqual([1, 2, 3]);
    });
});

const sha256Of = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

describe("buildEvidencePackage", () => {
    it("adds report, measures, evidence files and a manifest whose hashes match", async () => {
        const har = new TextEncoder().encode('{"log":{"entries":[]}}\n');
        const zip = await buildEvidencePackage({
            evidence: [
                { bytes: har, path: "evidence/har-none.har" },
                { bytes: har, path: "evidence/not-allowed.txt" },
            ],
            generatedAt: "2026-12-29T10:00:00.000Z",
            reportJson: sampleReport,
            siteHost: "example.test",
        });
        const files = readZip(zip);

        expect(Object.keys(files).sort()).toStrictEqual([
            "README.txt",
            "evidence/har-none.har",
            "manifest.json",
            "manifest.sha256",
            "measures.md",
            "report.json",
        ]);
        const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"])) as { files: { bytes: number; path: string; sha256: string }[] };
        const listed = manifest.files.find((entry) => entry.path === "evidence/har-none.har");

        expect(listed?.sha256).toBe(sha256Of(har));
        expect(listed?.bytes).toBe(har.length);
        expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        expect(new TextDecoder().decode(files["manifest.sha256"])).toBe(`${sha256Of(files["manifest.json"] ?? new Uint8Array())}  manifest.json\n`);
        expect(new TextDecoder().decode(files["measures.md"])).toContain("Datenschutzerklärung");
    });
});

describe("parseEvidenceFiles", () => {
    it("keeps only allowed paths with matching content types and drops anything else", () => {
        const har = Buffer.from("{}").toString("base64");
        const jpeg = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]).toString("base64");

        expect(
            parseEvidenceFiles([
                { base64: har, contentType: "application/json", path: "evidence/har-none.har" },
                { base64: jpeg, contentType: "image/jpeg", path: "evidence/screenshots/reject.jpg" },
                { base64: har, contentType: "image/jpeg", path: "evidence/har-none.har" },
                { base64: har, contentType: "application/json", path: "../secret.txt" },
            ]),
        ).toStrictEqual([
            { base64: har, contentType: "application/json", path: "evidence/har-none.har" },
            { base64: jpeg, contentType: "image/jpeg", path: "evidence/screenshots/reject.jpg" },
        ]);
    });
});
