/** The relative paths of evidence files, safe to build a ZIP entry and an R2 key from. */
const EVIDENCE_PATH = /^evidence\/(?:har-(?:none|reject|accept|gpc)\.har|screenshots\/(?:none|reject|accept|gpc)\.jpg)$/u;

const isEvidencePath = (path: string): boolean => EVIDENCE_PATH.test(path);

const evidenceContentType = (path: string): "application/json" | "image/jpeg" | undefined => {
    if (!EVIDENCE_PATH.test(path)) {
        return undefined;
    }

    return path.startsWith("evidence/har-") ? "application/json" : "image/jpeg";
};

export { EVIDENCE_PATH, evidenceContentType, isEvidencePath };
