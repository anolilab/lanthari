/**
 * The text of a page source as the rule `consent-services-vs-hosts` searches it: the blocks of `script` and `style` and
 * every tag removed. The consent ticket cuts a large page source down to this text, so both read the same two steps from
 * here. A module of its own and without imports, so the capture layer can use it without loading a rule.
 */

/** The page source without the blocks of one element (`script` or `style`), found with a plain search so a large page costs linear time. */
const dropBlocks = (html: string, tag: string): string => {
    const lower = html.toLowerCase();
    let kept = "";
    let from = 0;

    while (from < html.length) {
        const start = lower.indexOf(`<${tag}`, from);

        if (start === -1) {
            kept += html.slice(from);
            break;
        }

        kept += html.slice(from, start);

        const end = lower.indexOf(`</${tag}>`, start);

        from = end === -1 ? html.length : end + tag.length + 3;
    }

    return kept;
};

/** The text of a page source with every tag removed: each piece after an opening angle bracket loses everything up to the next closing one. */
const stripTags = (html: string): string =>
    html
        .split("<")
        .map((part, index) => (index === 0 ? part : part.slice(part.indexOf(">") + 1)))
        .join(" ");

/** Doing this again on its own result changes nothing, so a page source that was cut to its text is read as the whole source is. */
const pageText = (html: string): string => stripTags(dropBlocks(dropBlocks(html, "script"), "style"));

export default pageText;
