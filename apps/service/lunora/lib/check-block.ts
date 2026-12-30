/**
 * The host a block of the free check names (`public_check_blocks`, `lunora/public-checks.ts`): the bare host, lowercase, as punycode, without a `www.`, so
 * `Beispiel.DE`, `www.beispiel.de` and `https://beispiel.de/impressum` are one block. The checker refuses a block's host and its `www.` form, in both
 * languages; another host of the same domain (`shop.beispiel.de`) is its own block.
 */
export const bareHostOf = (input: string): string | undefined => {
    try {
        const host = new URL(`https://${input.trim().replace(/^[a-z]+:\/\//i, "")}`).hostname.replace(/^www\./, "");

        return host === "" ? undefined : host;
    } catch {
        return undefined;
    }
};
