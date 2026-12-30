/**
 * The code that runs inside the measured page, as plain expressions for the browser to evaluate (a page's Content-Security-
 * Policy does not restrict those). Two parts: the observers, installed before any script of the page runs, so no entry is
 * lost to a buffer that is full or to an observer that starts too late; and the read-out after the page has settled. Both
 * only collect: the arithmetic is in `metrics.ts`, which also treats the answer as untrusted.
 */

const MAX_ENTRIES = 500;
const MAX_TEXT = 300;

/** Installs the observers. The store hangs on the window under a key that is different in every run, hidden from enumeration. */
const observerProgram = (key: string): string => `
;(() => {
    const store = { lcp: [], longTasks: [], paints: [], shifts: [] };
    const keep = (list, entry) => { if (list.length < ${String(MAX_ENTRIES)}) { list.push(entry); } };
    const watch = (type, onEntry) => {
        try {
            new PerformanceObserver((entries) => { for (const entry of entries.getEntries()) { onEntry(entry); } }).observe({ buffered: true, type });
        } catch (error) {}
    };

    watch("largest-contentful-paint", (entry) => keep(store.lcp, {
        size: entry.size,
        tag: entry.element ? entry.element.tagName : "",
        time: entry.startTime,
        url: String(entry.url || "").slice(0, ${String(MAX_TEXT)}),
    }));
    watch("layout-shift", (entry) => keep(store.shifts, { hadRecentInput: entry.hadRecentInput, time: entry.startTime, value: entry.value }));
    watch("longtask", (entry) => keep(store.longTasks, { duration: entry.duration, start: entry.startTime }));
    watch("paint", (entry) => keep(store.paints, { name: entry.name, time: entry.startTime }));

    Object.defineProperty(window, ${JSON.stringify(key)}, { configurable: false, enumerable: false, value: store });
})();
`;

/** Reads what the observers collected, the navigation timing and the images the page shows. */
const readoutProgram = (key: string): string => `
(() => {
    const store = window[${JSON.stringify(key)}];

    if (!store) {
        return undefined;
    }

    const navigation = performance.getEntriesByType("navigation")[0];

    return {
        images: Array.from(document.images).slice(0, ${String(MAX_ENTRIES)}).map((image) => ({
            isBroken: image.complete && image.naturalWidth === 0 && image.checkVisibility() && !["0", "1"].includes(image.getAttribute("width")),
            naturalWidth: image.naturalWidth,
            url: String(image.currentSrc || image.src || "").slice(0, ${String(MAX_TEXT)}),
            width: image.clientWidth,
        })),
        lcp: store.lcp,
        longTasks: store.longTasks,
        navigation: navigation ? { loadEventEnd: navigation.loadEventEnd, responseStart: navigation.responseStart } : undefined,
        now: performance.now(),
        paints: store.paints,
        pixelRatio: window.devicePixelRatio,
        shifts: store.shifts,
    };
})()
`;

export { observerProgram, readoutProgram };
