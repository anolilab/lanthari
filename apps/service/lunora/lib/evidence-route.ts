/**
 * `/report-evidence/:runId`: the evidence package of a run as a ZIP, for a signed-in member who may export. The session decides the organisation, the
 * query `runs.exportReport` decides access, the run and the plan gate (`runs.export`), and the bucket is read only under the run's own evidence prefix.
 */
import type { httpAction } from "lunorash/server";

import { api } from "../_generated/api.js";
import { evidencePrefix } from "./evidence-store.js";
import { buildEvidencePackage } from "./evidence-package.js";
import type { EvidenceInputFile } from "./evidence-package.js";
import { refusalResponse, sessionOrganization } from "./http-session.js";
import type { ShotsBucket } from "./shots.js";

type HttpCtx = Parameters<Parameters<typeof httpAction>[0]>[0];

const HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex" };
const MAX_FILES = 20;

const jsonError = (error: string, status: number): Response => Response.json({ error }, { headers: HEADERS, status });

const readEvidence = async (bucket: ShotsBucket, prefix: string): Promise<EvidenceInputFile[]> => {
    const files: EvidenceInputFile[] = [];
    let cursor: string | undefined;

    for (let round = 0; round < 5 && files.length < MAX_FILES; round += 1) {
        // eslint-disable-next-line no-await-in-loop -- each round lists what the previous cursor left
        const page = await bucket.list({ limit: 100, prefix, ...(cursor === undefined ? {} : { cursor }) });

        const read = await Promise.all(
            page.objects.slice(0, MAX_FILES - files.length).map(async (object) => {
                const stored = await bucket.get(object.key);

                if (stored?.body === null || stored?.body === undefined) {
                    return undefined;
                }

                const bytes = new Uint8Array(await new Response(stored.body).arrayBuffer());
                const path = `evidence/${object.key.slice(prefix.length)}`;

                return { bytes, path };
            }),
        );

        for (const file of read) {
            if (file !== undefined) {
                files.push(file);
            }
        }

        if (page.truncated !== true || page.cursor === undefined || page.cursor === "") {
            break;
        }

        cursor = page.cursor;
    }

    return files;
};

/** The package route. Returns 401 without a session, 403 for a caller the query refuses, 404 for a missing run, 200 with the ZIP otherwise. */
export const reportEvidence = async (ctx: HttpCtx, request: Request, bucketOf: () => Promise<ShotsBucket | undefined>): Promise<Response> => {
    const session = await sessionOrganization(ctx);
    const [, , runId = ""] = new URL(request.url).pathname.split("/");

    if (session === undefined) {
        return jsonError("unauthorized", 401);
    }

    try {
        const exported = await ctx.forShard(session.organizationId).runQuery(api.runs.exportReport, { runId: runId as never });
        let siteHost = exported.filename.replace(/\.[A-Za-z0-9]+$/u, "").replace(/-\d{4}-\d{2}-\d{2}$/u, "");

        try {
            const parsed: unknown = JSON.parse(exported.json);

            if (typeof parsed === "object" && parsed !== null && typeof (parsed as { site?: unknown }).site === "string") {
                siteHost = (parsed as { site: string }).site;
            }
        } catch {
            // The file name still names the site.
        }

        const bucket = await bucketOf();
        const evidence = bucket === undefined ? [] : await readEvidence(bucket, evidencePrefix(session.organizationId, runId));
        const generatedAt = new Date().toISOString();
        const zip = await buildEvidencePackage({ evidence, generatedAt, reportJson: exported.json, siteHost });
        const filename = `${exported.filename.replace(/\.json$/u, "")}-evidence.zip`;

        return new Response(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer, {
            headers: {
                ...HEADERS,
                "content-disposition": `attachment; filename="${filename.replaceAll(/[^A-Za-z0-9._-]/gu, "-")}"`,
                "content-type": "application/zip",
                "x-content-type-options": "nosniff",
            },
            status: 200,
        });
    } catch (error) {
        return refusalResponse(error, HEADERS, "evidence.export_failed");
    }
};
