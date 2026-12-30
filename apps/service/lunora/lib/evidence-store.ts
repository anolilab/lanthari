import type { EngineEvidenceFile } from "./engine.js";
import type { ShotsBucket } from "./shots.js";
import { runPrefix } from "./shots.js";

/** The prefix of a run's evidence artifacts in the pictures bucket; deletion with the run empties it as it empties the pictures. */
export const evidencePrefix = (organizationId: string, runId: string): string => `${runPrefix(organizationId, runId)}evidence/`;

/** Writes the engine's evidence files under the run's prefix. Never throws: a file that does not go in is left out. */
export const storeRunEvidence = async (
    bucket: ShotsBucket,
    scope: { organizationId: string; runId: string },
    files: ReadonlyArray<EngineEvidenceFile>,
): Promise<number> => {
    const scopePrefix = runPrefix(scope.organizationId, scope.runId);
    const results = await Promise.allSettled(
        files.map(async (file) => {
            const bytes = Uint8Array.from(atob(file.base64), (char) => char.charCodeAt(0));

            await bucket.put(`${scopePrefix}${file.path}`, bytes, { httpMetadata: { contentType: file.contentType } });
        }),
    );

    return results.filter((result) => result.status === "fulfilled").length;
};
