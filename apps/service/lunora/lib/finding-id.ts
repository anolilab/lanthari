/** A finding's place in the page, from its anchor: the website page links straight to it. */
export const findingElementId = (anchor: string): string => {
    let hash = 0;

    for (const char of anchor) {
        hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) | 0;
    }

    return `f-${(hash >>> 0).toString(36)}`;
};
