const escapeXml = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** A sitemap document for `entries`, each a path on `baseUrl` with the day it last changed when that is known. */
export const buildSitemap = (baseUrl: string, entries: ReadonlyArray<{ lastmod?: string | undefined; path: string }>): string => {
    const urls = entries.map(({ lastmod, path }) => {
        const modified = lastmod === undefined ? "" : `<lastmod>${escapeXml(lastmod)}</lastmod>`;

        return `<url><loc>${escapeXml(`${baseUrl}${path}`)}</loc>${modified}</url>`;
    });

    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
};
