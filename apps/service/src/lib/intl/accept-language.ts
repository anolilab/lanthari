// A browser sends a weighted list such as `de-DE,de;q=0.9,en;q=0.5`. Real headers stay far below this length.
const MAX_HEADER_LENGTH = 256;

const QUALITY_PARAMETER = /^q=/i;

// A quality value as RFC 9110 allows it: 0 to 1 with up to three decimals.
const QUALITY = /^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i;

/**
 * The supported locale an `Accept-Language` header prefers, or `undefined` when none matches.
 * The primary subtag is matched case-insensitively (`de-AT` gives `de`), the highest `q` wins, and the header order
 * breaks ties. `*`, unknown languages and `q=0` are ignored, as is an entry with a malformed `q`. Only the complete
 * entries within the first 256 characters are read.
 */
const pickAcceptedLocale = (header: string, supported: ReadonlyArray<string>): string | undefined => {
    const known = new Set(supported);
    let best: string | undefined;
    let bestQuality = 0;
    let list = header;

    if (list.length > MAX_HEADER_LENGTH) {
        // The cut can split the last entry (`en;q=0.1` read as `en`, so as q=1), so keep complete entries only.
        list = list.slice(0, MAX_HEADER_LENGTH);
        list = list.slice(0, Math.max(list.lastIndexOf(","), 0));
    }

    for (const entry of list.split(",")) {
        const [range = "", ...parameters] = entry.split(";");
        const locale = range.trim().split("-", 1)[0]?.toLowerCase() ?? "";

        if (!known.has(locale)) {
            continue;
        }

        let quality = 1;

        for (const parameter of parameters) {
            const trimmed = parameter.trim();

            if (QUALITY_PARAMETER.test(trimmed)) {
                quality = Number(QUALITY.exec(trimmed)?.[1] ?? 0);
            }
        }

        if (quality > bestQuality) {
            best = locale;
            bestQuality = quality;
        }
    }

    return best;
};

export default pickAcceptedLocale;
