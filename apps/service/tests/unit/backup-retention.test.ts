import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * The privacy notice says nightly backups are deleted after 30 days. The only thing that deletes is the bucket's own lifecycle rule in
 * `alchemy.run.ts` (the scheduled job only reports, it never deletes), and the program cannot be run without an account, so this reads
 * its text. Nothing here talks to Cloudflare.
 */
const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const program = readFileSync(here("../../alchemy.run.ts"), "utf8");
const server = readFileSync(here("../../lunora/server.ts"), "utf8");

const bucketBlock = (name: string): string => {
    const start = program.indexOf(`R2.Bucket("${name}"`);

    expect(start).toBeGreaterThan(-1);

    return program.slice(start, program.indexOf(".pipe(", start));
};

describe("the backup bucket's retention", () => {
    it("keeps the retention in one named constant, set to 30 days", () => {
        expect(program).toMatch(/const BACKUP_RETENTION_DAYS = 30;/u);
    });

    it("deletes every object of the bucket once it is that many days old", () => {
        const block = bucketBlock("BACKUP_BUCKET");

        expect(block).toContain('name: "lunora-backups"');
        expect(block).toMatch(/deleteObjectsTransition: \{ condition: \{ maxAge: BACKUP_RETENTION_DAYS \* 24 \* 60 \* 60, type: "Age" \} \}/u);
        // No prefix: the snapshot and its manifest sit side by side and both go.
        expect(block).not.toMatch(/prefix/iu);
    });

    it("keeps aborting stale multipart uploads", () => {
        expect(bucketBlock("BACKUP_BUCKET")).toContain("abortStaleUploads");
    });

    it("leaves the screenshot bucket's own 760-day rule alone", () => {
        expect(bucketBlock("SHOTS_BUCKET")).toContain("760 * 24 * 60 * 60");
    });

    it("is the same window the job reports on (one snapshot a night, 30 nights)", () => {
        expect(server).toContain("backupRetain: 30,");
    });
});
