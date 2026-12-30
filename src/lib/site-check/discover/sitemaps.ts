import { urlKey } from "@/lib/site-check/scan/scan";
import { parseSitemapEntries } from "@/lib/site-check/scan/sitemap";

/**
 * Reads the sitemap files of a site and lists the page addresses in them, with their `lastmod` when there is one. An index
 * file adds the files it names (down to a depth limit), a URL set adds addresses. Only addresses on the site count. The caps
 * on files, depth and addresses keep a huge sitemap from costing more than a check may take; when one is hit the list says
 * it is cut.
 */

interface SitemapLimits {
    /** Index files inside index files, at most: the first file is depth 1. */
    depth: number;
    files: number;
    urls: number;
    /** Files asked for at once. */
    wave: number;
}

/** A sitemap file as the caller read it: its text, and whether the text was cut at a size limit. */
interface FileText {
    text: string;
    truncated: boolean;
}

interface PageAddress {
    lastmod?: string | undefined;
    url: string;
}

interface SitemapDiscovery {
    entries: PageAddress[];
    /** True when a file, depth or address cap, or a cut file, left addresses out. */
    truncated: boolean;
}

interface SitemapInput {
    /** The sitemap files to start from. */
    first: ReadonlyArray<string>;
    /** Whether a file that an index file names may be read (a check that follows robots.txt): the files in `first` are read whatever it says. A file it refuses is not read and `onChildClosed` is told. */
    isChildAllowed?: ((url: string) => Promise<boolean>) | undefined;
    isOnSite: (url: string) => boolean;
    limits: SitemapLimits;
    onChildClosed?: ((url: string) => void) | undefined;
    /** The text of a file, or undefined when it did not answer with 200 or was not read. */
    readFile: (url: string) => Promise<FileText | undefined>;
}

interface QueuedFile {
    depth: number;
    url: string;
}

const withoutFragment = (url: string): string => {
    if (!URL.canParse(url)) {
        return url;
    }

    const parsed = new URL(url);

    parsed.hash = "";

    return parsed.href;
};

const WEB_PROTOCOL = /^https?:$/;

const isWeb = (url: string): boolean => URL.canParse(url) && WEB_PROTOCOL.test(new URL(url).protocol);

/** What the reading has found so far, and the rules for taking an entry in. */
class Found {
    public readonly entries = new Map<string, PageAddress>();
    public isCut = false;
    /** The files already queued or read, by address, so a loop or a repeat is read once. */
    public readonly known: Set<string>;
    public readonly limits: SitemapLimits;
    public readonly queue: QueuedFile[];

    public constructor(first: ReadonlyArray<string>, limits: SitemapLimits) {
        this.limits = limits;
        this.known = new Set(first.map((url) => urlKey(url) ?? url));
        this.queue = first.map((url) => {
            return { depth: 1, url };
        });
    }

    /** Records that the list is cut when `isTruncated`. */
    public noteCut(isTruncated: boolean): void {
        this.isCut ||= isTruncated;
    }

    /** Takes an index file's entry: a file to read next, unless it is known already or lies deeper than the limit. */
    public addFile(url: string, key: string, depth: number): void {
        if (this.known.has(key)) {
            return;
        }

        this.known.add(key);

        if (depth >= this.limits.depth) {
            this.isCut = true;
        } else {
            this.queue.push({ depth: depth + 1, url });
        }
    }

    /** Takes a URL set's entry: a page address, once, up to the cap. */
    public addAddress(url: string, key: string, lastmod: string | undefined): void {
        const existing = this.entries.get(key);

        if (existing !== undefined) {
            existing.lastmod ??= lastmod;
        } else if (this.entries.size >= this.limits.urls) {
            this.isCut = true;
        } else {
            this.entries.set(key, { lastmod, url });
        }
    }
}

/** Takes what one file lists into `found`: only addresses on the site count. */
const takeFile = (found: Found, file: QueuedFile, result: FileText, isOnSite: (url: string) => boolean): void => {
    const { entries: listed, kind } = parseSitemapEntries(result.text);

    found.noteCut(result.truncated);

    for (const { lastmod, loc } of listed) {
        const url = withoutFragment(loc);
        const key = urlKey(url) ?? url;

        if (isWeb(url) && isOnSite(url)) {
            if (kind === "index") {
                found.addFile(url, key, file.depth);
            } else {
                found.addAddress(url, key, lastmod);
            }
        }
    }
};

const discoverSitemaps = async (input: SitemapInput): Promise<SitemapDiscovery> => {
    const { first, limits, readFile } = input;
    const found = new Found(first, limits);
    let files = 0;

    // Once the address cap is reached, more files could only add addresses that are left out: they are not read.
    while (found.queue.length > 0 && files < limits.files && found.entries.size < limits.urls) {
        const wave = found.queue.splice(0, Math.min(limits.wave, limits.files - files));

        files += wave.length;

        // eslint-disable-next-line no-await-in-loop -- the next wave is known only after this one has been read
        const read = await Promise.all(
            wave.map(async (file) => {
                if (file.depth > 1 && input.isChildAllowed !== undefined && !(await input.isChildAllowed(file.url))) {
                    input.onChildClosed?.(file.url);

                    return undefined;
                }

                return readFile(file.url);
            }),
        );

        for (const [index, result] of read.entries()) {
            const file = wave[index];

            if (result !== undefined && file !== undefined) {
                takeFile(found, file, result, input.isOnSite);
            }
        }
    }

    // Files left in the queue were not read because of the file or address cap.
    // eslint-disable-next-line unicorn/prefer-iterator-to-array -- the lib target has no Iterator#toArray
    return { entries: [...found.entries.values()], truncated: found.isCut || found.queue.length > 0 };
};

export type { FileText, PageAddress, SitemapDiscovery, SitemapLimits };
export { discoverSitemaps };
