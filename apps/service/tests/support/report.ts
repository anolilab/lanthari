import type { EngineReport } from "../../lunora/lib/findings";

/** A report in the engine's JSON shape. `notTested` makes the run partial, as it is on a machine without a browser. */
export const report = (options: { findings?: { observation: string; ruleId: string; severity?: string }[]; notApplicable?: number; notTested?: number; rulesVersion?: number } = {}): EngineReport => {
    const findings = (options.findings ?? []).map((finding, index) => ({
        basis: [],
        group: "technical",
        id: `F${index + 1}`,
        kind: "measured",
        needsLegalReview: false,
        observation: finding.observation,
        recommendation: "…",
        ruleId: finding.ruleId,
        severity: finding.severity ?? "low",
        state: "found",
        stepKey: "technical",
        title: finding.ruleId,
    }));
    const count = (severity: string): number => findings.filter((finding) => finding.severity === severity).length;

    return {
        counts: { high: count("high"), low: count("low"), medium: count("medium"), ok: 5, total: findings.length },
        findings,
        fine: [],
        locale: "de",
        notTested: [
            ...Array.from({ length: options.notTested ?? 0 }, (_, index) => ({ group: "consent", id: `NT${index + 1}`, reason: "Für diese Prüfung stand kein Browser zur Verfügung.", ruleId: `consent-${index}`, state: "not-tested", title: "…" })),
            ...Array.from({ length: options.notApplicable ?? 0 }, (_, index) => ({ group: "shop", id: `NA${index + 1}`, reason: "Die Seite sieht nicht nach einem Online-Shop aus.", ruleId: `shop-${index}`, state: "not-applicable", title: "…" })),
        ],
        pagesChecked: 12,
        rulesAsOf: "2026-11-28",
        rulesVersion: options.rulesVersion ?? 3,
        scannedOn: "2026-11-30",
        schemaVersion: 1,
    } as unknown as EngineReport;
};
