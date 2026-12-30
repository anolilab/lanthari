import type { PerformanceMetrics, PerformancePage, PerformanceScan } from "@/lib/site-check/performance/types";

/** A page that loads well: every number under every limit. Rule tests override the one number they judge. */
const goodMetrics = (): PerformanceMetrics => {
    return {
        bytes: { document: 20_000, font: 30_000, image: 200_000, other: 0, script: 150_000, style: 20_000 },
        cls: 0.02,
        fcp: 1200,
        images: [],
        lcp: 1800,
        lcpElement: "h1",
        requests: 20,
        tbt: 80,
        totalBytes: 420_000,
        ttfb: 300,
    };
};

const ORIGIN = "https://example.test";

const measured = (overrides: Partial<PerformanceMetrics> = {}, path = "/", role: PerformancePage["role"] = "start"): PerformancePage => {
    return { metrics: { ...goodMetrics(), ...overrides }, role, state: "measured", url: `${ORIGIN}${path}` };
};

const scanOf = (...pages: PerformancePage[]): PerformanceScan => {
    return { pages };
};

export { goodMetrics, measured, ORIGIN, scanOf };
