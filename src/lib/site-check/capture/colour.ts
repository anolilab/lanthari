/**
 * Colour and contrast, as the consent rules compare buttons. The browser reports computed colours as text; this reads the
 * forms Chromium produces for them (`rgb()`, `rgba()`, `color(srgb ...)`) and works out the contrast ratio of WCAG 2.x. A
 * colour in any other form (`oklch()`, `lab()`, a gradient) is not read, and the ratio is then left out instead of guessed.
 */

interface Rgba {
    alpha: number;
    blue: number;
    green: number;
    red: number;
}

const WHITE: Rgba = { alpha: 1, blue: 255, green: 255, red: 255 };

const FUNCTION = /^(rgba?|color)\(([^)]*)\)$/i;
const SEPARATORS = /[\s,/]+/;

/** A number, or a percentage of `scale`. Undefined when the text is neither. */
const component = (text: string, scale: number): number | undefined => {
    const isPercent = text.endsWith("%");
    const value = Number(isPercent ? text.slice(0, -1) : text);

    if (text === "" || !Number.isFinite(value)) {
        return undefined;
    }

    return Math.min(Math.max(isPercent ? (value / 100) * scale : value, 0), scale);
};

const parseColour = (text: string): Rgba | undefined => {
    const value = text.trim();

    if (value.toLowerCase() === "transparent") {
        return { alpha: 0, blue: 0, green: 0, red: 0 };
    }

    const match = FUNCTION.exec(value);

    if (!match) {
        return undefined;
    }

    const isSrgb = match[1]?.toLowerCase() === "color";
    const tokens = (match[2] ?? "")
        .trim()
        .split(SEPARATORS)
        .filter((token) => token !== "");

    // `color(srgb r g b)` names its colour space first, and its channels run from 0 to 1.
    if (isSrgb && tokens.shift()?.toLowerCase() !== "srgb") {
        return undefined;
    }

    if (tokens.length !== 3 && tokens.length !== 4) {
        return undefined;
    }

    const scale = isSrgb ? 1 : 255;
    const factor = isSrgb ? 255 : 1;
    const red = component(tokens[0] ?? "", scale);
    const green = component(tokens[1] ?? "", scale);
    const blue = component(tokens[2] ?? "", scale);
    const alpha = tokens[3] === undefined ? 1 : component(tokens[3], 1);

    if (red === undefined || green === undefined || blue === undefined || alpha === undefined) {
        return undefined;
    }

    return { alpha, blue: blue * factor, green: green * factor, red: red * factor };
};

const over = (top: Rgba, below: Rgba): Rgba => {
    const alpha = top.alpha + below.alpha * (1 - top.alpha);

    if (alpha === 0) {
        return { alpha: 0, blue: 0, green: 0, red: 0 };
    }

    const mix = (a: number, b: number): number => (a * top.alpha + b * below.alpha * (1 - top.alpha)) / alpha;

    return { alpha, blue: mix(top.blue, below.blue), green: mix(top.green, below.green), red: mix(top.red, below.red) };
};

/**
 * The colour a stack of backgrounds adds up to. `layers` runs from the element outwards, as the page reports it; the page's
 * own canvas is white. Undefined when a layer cannot be read.
 */
const compositeLayers = (layers: ReadonlyArray<string>): Rgba | undefined => {
    let result = WHITE;

    for (let index = layers.length - 1; index >= 0; index -= 1) {
        const layer = parseColour(layers[index] ?? "");

        if (layer === undefined) {
            return undefined;
        }

        result = over(layer, result);
    }

    return result;
};

const linear = (value: number): number => {
    const scaled = value / 255;

    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
};

const luminance = (colour: Rgba): number => 0.2126 * linear(colour.red) + 0.7152 * linear(colour.green) + 0.0722 * linear(colour.blue);

/** The WCAG contrast ratio of two opaque colours, rounded to two places: 1 for no contrast, 21 for black on white. */
const contrastRatio = (a: Rgba, b: Rgba): number => {
    const first = luminance(a);
    const second = luminance(b);
    const ratio = (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);

    return Math.round(ratio * 100) / 100;
};

const toText = (colour: Rgba): string => `rgb(${String(Math.round(colour.red))}, ${String(Math.round(colour.green))}, ${String(Math.round(colour.blue))})`;

interface ButtonColours {
    background: string;
    color: string;
    /** Undefined when either colour could not be read. */
    contrast?: number | undefined;
}

/** The background a button shows, its text colour over that background, and the contrast between the two. */
const buttonColours = (color: string, backgroundLayers: ReadonlyArray<string>): ButtonColours => {
    const background = compositeLayers(backgroundLayers);
    const text = parseColour(color);

    if (background === undefined || text === undefined) {
        return { background: backgroundLayers[0] ?? "", color };
    }

    const shown = over(text, background);

    return { background: toText(background), color: toText(shown), contrast: contrastRatio(shown, background) };
};

export type { ButtonColours, Rgba };
export { buttonColours, compositeLayers, contrastRatio, parseColour };
