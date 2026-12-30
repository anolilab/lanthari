import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

const ENGINE = "../../../../src/lib/site-check/domain";
const SCANNING_TERMS = read("../../src/routes/scanning-terms.tsx");
const SUB_PROCESSORS = read("../../src/routes/sub-processors.tsx");

/** The host of every address the engine writes as a literal in the file. */
const hostsIn = (source: string): string[] => [...source.matchAll(/"https:\/\/([a-z0-9.-]+)\//g)].map((match) => match[1] as string);

describe("the pages that name the public services the engine asks about a domain", () => {
    it("name every host the engine's DNS-over-HTTPS and RDAP lookups call", () => {
        const hosts = [...new Set([...hostsIn(read(`${ENGINE}/doh.server.ts`)), ...hostsIn(read(`${ENGINE}/expiry.server.ts`))])];

        expect(hosts).toStrictEqual(expect.arrayContaining(["cloudflare-dns.com", "dns.google", "data.iana.org"]));
        for (const host of hosts) {
            expect(SCANNING_TERMS, `scanning-terms.tsx names ${host}`).toContain(host);
            expect(SUB_PROCESSORS, `sub-processors.tsx names ${host}`).toContain(host);
        }
    });
});
