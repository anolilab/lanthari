/** Hands a text to the browser as a file download. A leading byte order mark in `content` is kept (spreadsheets need it). */
export const downloadText = (filename: string, content: string, type: string): void => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = Object.assign(document.createElement("a"), { download: filename, href: url });

    link.click();
    URL.revokeObjectURL(url);
};
