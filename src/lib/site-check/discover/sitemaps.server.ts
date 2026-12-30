import type { FileText } from "@/lib/site-check/discover/sitemaps";
import type { Fetcher, Outcome } from "@/lib/site-check/fetch.server";
import { gunzipBytes } from "@/lib/site-check/fetch.server";
import type { PageResponse } from "@/lib/site-check/http-types";

/** Reading a sitemap file through the fetcher: the bytes it gave, unzipped when they are gzip, as the text `discoverSitemaps` reads. */

/**
 * A sitemap file's text: gzip files are unzipped, found by their first bytes and not by their name or headers. A cut file keeps
 * what was read. A file that claims to be gzip and is not gives nothing.
 */
const sitemapText = async (bytes: Buffer, isCut: boolean): Promise<FileText | undefined> => {
    const isGzip = bytes[0] === 0x1f && bytes[1] === 0x8b;

    if (!isGzip) {
        return { text: new TextDecoder().decode(bytes), truncated: isCut };
    }

    try {
        const unzipped = await gunzipBytes(bytes);

        // Nothing came out of bytes that start like gzip: they are not gzip.
        return unzipped.bytes.length === 0 ? undefined : { text: new TextDecoder().decode(unzipped.bytes), truncated: isCut || unzipped.truncated };
    } catch {
        return undefined;
    }
};

/** Reads one sitemap file, records it with its text, and returns the text when the file answered with 200. */
const readSitemapFile = async (
    fetcher: Fetcher,
    url: string,
    site: string,
    record: (outcome: Outcome) => PageResponse | undefined,
    isRedirectAllowed?: (target: string) => Promise<boolean>,
): Promise<FileText | undefined> => {
    // A check that follows robots.txt asks for no address a redirect of the file leads to that the robots.txt of its host closes (`page-not-read`).
    const outcome = await fetcher.get(url, "sitemap", { bytes: true, ...(isRedirectAllowed !== undefined && { isRedirectAllowed }), site });

    if (!("page" in outcome)) {
        record(outcome);

        return undefined;
    }

    const { bytes, ...page } = outcome.page;
    const file = await sitemapText(bytes ?? Buffer.alloc(0), page.truncated === true);

    if (file === undefined) {
        record({ incomplete: { reason: "error", role: "sitemap", url } });

        return undefined;
    }

    record({ page: { ...page, body: file.text, truncated: file.truncated } });

    return page.status === 200 ? file : undefined;
};

export default readSitemapFile;
