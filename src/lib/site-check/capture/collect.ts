/**
 * Reads what a page shows, inside the page. `collectPage` is sent to the browser as text and runs there, so it holds
 * everything it uses: no import, no helper from this file, and nothing but plain data goes in and comes out. It reads
 * attributes, geometry and computed styles; it never reads the value of a form field and clicks nothing. The one thing it
 * changes is the scroll position, which a hit test of a link below the fold needs, and it puts it back.
 */

interface CollectArgs {
    /** Words that make a link a legal link: the hit test runs for these only. Lower case. */
    keywords: ReadonlyArray<string>;
}

interface RawButton {
    /** Computed background colours from the button outwards, up to the first opaque one. */
    backgroundLayers: string[];
    bounds: { height: number; width: number; x: number; y: number };
    color: string;
    fontSize: number;
    fontWeight: number;
    isInViewport: boolean;
    layer?: "first" | "second";
    text: string;
}

interface RawFacts {
    bannerCoversViewport: boolean;
    buttons: RawButton[];
    forms: { action: string; fields: string[]; method: string }[];
    hasChallengeMarker: boolean;
    headings: { level: number; text: string }[];
    links: { href: string; isReachable?: boolean; text: string }[];
    meta: { content: string; key: string }[];
    textLength: number;
    title: string;
    toggles: { isChecked: boolean; isDisabled: boolean; isInBanner: boolean; kind: "checkbox" | "radio" | "switch"; label: string }[];
    viewport: { height: number; width: number };
}

/* eslint-disable unicorn/no-null -- the DOM returns null for what is missing */
/* eslint-disable sonarjs/cognitive-complexity, sonarjs/no-nested-conditional, e18e/prefer-static-regex, unicorn/prefer-query-selector -- the function runs inside the page: it cannot use anything from this module, so its regular expressions and helpers live in its body */
/* eslint-disable @typescript-eslint/no-unsafe-type-assertion, @typescript-eslint/prefer-nullish-coalescing, unicorn/prefer-dom-node-text-content, unicorn/prefer-number-coercion -- it reads rendered text (`innerText`), CSS lengths such as `16px` and attributes where an empty string means missing, which the stricter forms would read differently */
const collectPage = (args: CollectArgs): RawFacts => {
    const MAX_LINKS = 600;
    const MAX_BUTTONS = 150;
    const MAX_ITEMS = 100;
    const MAX_HIT_TESTS = 40;
    const BANNER_HINT = /cookie|consent|cmp|gdpr|privacy|banner|usercentrics|borlabs|onetrust|complianz|didomi|c15t/i;

    const viewport = { height: window.innerHeight, width: window.innerWidth };
    const cut = (value: string | null | undefined, max = 200): string => (value ?? "").replaceAll(/\s+/g, " ").trim().slice(0, max);

    const isShown = (element: Element): boolean => {
        const rect = element.getBoundingClientRect();

        if (rect.width <= 0 || rect.height <= 0) {
            return false;
        }

        const style = getComputedStyle(element);

        return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) !== 0;
    };

    const classText = (element: Element): string => (typeof element.className === "string" ? element.className : "");

    const bannerRootOf = (element: Element): Element | null => {
        for (let node: Element | null = element; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
            const role = node.getAttribute("role");

            if (
                role === "dialog" ||
                role === "alertdialog" ||
                node.getAttribute("aria-modal") === "true" ||
                BANNER_HINT.test(`${node.id} ${classText(node)}`)
            ) {
                return node;
            }
        }

        return null;
    };

    const hitTest = (link: HTMLAnchorElement): boolean | undefined => {
        const first = link.getBoundingClientRect();

        if (first.width <= 0 || first.height <= 0) {
            return undefined;
        }

        const scroll = { x: window.scrollX, y: window.scrollY };

        if (first.bottom < 0 || first.top > viewport.height || first.right < 0 || first.left > viewport.width) {
            link.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
        }

        const rect = link.getBoundingClientRect();
        const x = Math.min(Math.max(rect.left + rect.width / 2, 0), viewport.width - 1);
        const y = Math.min(Math.max(rect.top + rect.height / 2, 0), viewport.height - 1);
        const hit = document.elementFromPoint(x, y);
        const isReachable = hit !== null && link.contains(hit);

        window.scrollTo(scroll.x, scroll.y);

        return isReachable;
    };

    let hitTests = 0;

    const links = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].slice(0, MAX_LINKS).map((anchor) => {
        const text = cut(anchor.textContent || anchor.getAttribute("aria-label") || anchor.title);
        const haystack = `${text} ${anchor.href}`.toLowerCase();
        // A hit test may scroll the page, so it runs for the legal links only, and for a bounded number of them.
        const isLegal = hitTests < MAX_HIT_TESTS && args.keywords.some((word) => haystack.includes(word));

        if (isLegal) {
            hitTests += 1;
        }

        const reachable = isLegal ? hitTest(anchor) : undefined;

        return { href: anchor.href, text, ...(reachable !== undefined && { isReachable: reachable }) };
    });

    const backgroundLayersOf = (element: Element): string[] => {
        const layers: string[] = [];

        for (let node: Element | null = element; node && layers.length < 12; node = node.parentElement) {
            const colour = getComputedStyle(node).backgroundColor;
            const alpha = /^rgba\([^)]*,\s*([\d.]+)\)$/.exec(colour)?.[1];

            if (colour === "transparent" || (alpha !== undefined && Number(alpha) === 0)) {
                continue;
            }

            layers.push(colour);

            if (alpha === undefined || Number(alpha) === 1) {
                break;
            }
        }

        return layers;
    };

    const buttons: RawButton[] = [];

    for (const element of document.querySelectorAll<HTMLElement>(
        'button, [role="button"], input[type="button"], input[type="submit"], a[class*="btn" i], a[class*="button" i]',
    )) {
        if (buttons.length >= MAX_BUTTONS) {
            break;
        }

        const isRendered = isShown(element);
        const root = bannerRootOf(element);
        const text = cut(element.innerText || (element as HTMLInputElement).value || element.getAttribute("aria-label") || element.title, 100);

        // A hidden button counts only when it sits in a banner that is on screen: that is the banner's second layer.
        if (text === "" || (!isRendered && (root === null || !isShown(root)))) {
            continue;
        }

        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const weight = Number.parseInt(style.fontWeight, 10);
        let layer: "first" | "second" | undefined;

        if (root !== null) {
            layer = isRendered ? "first" : "second";
        }

        const button: RawButton = {
            backgroundLayers: backgroundLayersOf(element),
            bounds: { height: rect.height, width: rect.width, x: rect.x, y: rect.y },
            color: style.color,
            fontSize: Number.parseFloat(style.fontSize),
            fontWeight: Number.isFinite(weight) ? weight : style.fontWeight === "bold" ? 700 : 400,
            isInViewport: isRendered && rect.bottom > 0 && rect.right > 0 && rect.top < viewport.height && rect.left < viewport.width,
            text,
        };

        if (layer !== undefined) {
            button.layer = layer;
        }

        buttons.push(button);
    }

    const labelOf = (element: HTMLElement): string => {
        const input = element as HTMLInputElement;
        const labelled = element
            .getAttribute("aria-labelledby")
            ?.split(" ")
            .map((id) => document.getElementById(id)?.textContent ?? "")
            .join(" ");

        return cut(
            input.labels?.[0]?.textContent ||
                element.getAttribute("aria-label") ||
                labelled ||
                element.closest("label")?.textContent ||
                element.parentElement?.textContent,
            100,
        );
    };

    const toggles = [
        ...document.querySelectorAll<HTMLElement>('input[type="checkbox"], input[type="radio"], [role="switch"], [role="checkbox"], [role="radio"]'),
    ]
        .slice(0, MAX_ITEMS)
        .map((element) => {
            const input = element as HTMLInputElement;
            const role = element.getAttribute("role");
            const isInput = element.tagName === "INPUT";
            let kind: "checkbox" | "radio" | "switch" = "checkbox";

            if (role === "switch") {
                kind = "switch";
            } else if ((isInput ? input.type : role) === "radio") {
                kind = "radio";
            }

            return {
                isChecked: isInput ? input.checked : element.getAttribute("aria-checked") === "true",
                isDisabled: (isInput && input.disabled) || element.getAttribute("aria-disabled") === "true",
                isInBanner: bannerRootOf(element) !== null,
                kind,
                label: labelOf(element),
            };
        });

    const forms = [...document.forms].slice(0, MAX_ITEMS).map((form) => {
        // Types and names only: a field's value is never read.
        const fields = [...form.elements]
            .filter((field) => ["INPUT", "SELECT", "TEXTAREA"].includes(field.tagName))
            .slice(0, MAX_ITEMS)
            .map((field) => {
                const input = field as HTMLInputElement;
                const type = field.tagName === "INPUT" ? input.type : field.tagName.toLowerCase();

                return `${type}:${cut(input.name || field.id, 60)}`;
            });

        return { action: form.action, fields, method: (form.getAttribute("method") ?? "get").toLowerCase() };
    });

    const headings = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].slice(0, MAX_ITEMS).map((heading) => {
        return { level: Number(heading.tagName.slice(1)), text: cut(heading.textContent) };
    });

    const meta = [...document.querySelectorAll("meta")]
        .map((element) => {
            return {
                content: cut(element.getAttribute("content"), 300),
                key: element.getAttribute("name") ?? element.getAttribute("property") ?? element.getAttribute("http-equiv") ?? "",
            };
        })
        .filter((entry) => entry.key !== "")
        .slice(0, MAX_ITEMS);

    // A banner that covers the page is a fixed element that spans the viewport and says it is a dialog or a consent tool, or sits on top.
    const isBannerCoversViewport = [...document.querySelectorAll<HTMLElement>("div, section, aside, dialog, form")].slice(0, 4000).some((element) => {
        const rect = element.getBoundingClientRect();

        if (rect.width < viewport.width * 0.9 || rect.height < viewport.height * 0.9 || !isShown(element)) {
            return false;
        }

        const style = getComputedStyle(element);
        const isDialog =
            ["alertdialog", "dialog"].includes(element.getAttribute("role") ?? "") ||
            element.getAttribute("aria-modal") === "true" ||
            element.tagName === "DIALOG";
        const zIndex = Number.parseInt(style.zIndex, 10);

        return (
            style.position === "fixed" && (isDialog || BANNER_HINT.test(`${element.id} ${classText(element)}`) || (Number.isFinite(zIndex) && zIndex >= 1000))
        );
    });

    const hasChallengeMarker =
        document.querySelector('#challenge-form, #cf-challenge-running, .cf-browser-verification, #px-captcha, [id^="cf-chl"], form[action*="__cf_chl"]') !==
        null;

    return {
        bannerCoversViewport: isBannerCoversViewport,
        buttons,
        forms,
        hasChallengeMarker,
        headings,
        links,
        meta,
        textLength: document.documentElement.innerText.length,
        title: cut(document.title),
        toggles,
        viewport,
    };
};
/* eslint-enable unicorn/no-null */

/** What the page holds in `localStorage` and `sessionStorage`, with values cut to 200 characters. Reads only; a blocked store gives nothing. */
const collectStorage = (): { key: string; kind: "local" | "session"; value: string }[] => {
    const entries: { key: string; kind: "local" | "session"; value: string }[] = [];

    for (const [kind, store] of [
        ["local", () => localStorage],
        ["session", () => sessionStorage],
    ] as const) {
        try {
            const storage = store();

            for (let index = 0; index < Math.min(storage.length, 200); index += 1) {
                const key = storage.key(index);

                if (key !== null) {
                    entries.push({ key: key.slice(0, 200), kind, value: (storage.getItem(key) ?? "").slice(0, 200) });
                }
            }
        } catch {
            // The page blocks this store.
        }
    }

    return entries;
};

/** What the browser probe reads besides the page content: CMP globals, DOM depth, fingerprint counters and consent strings. */
interface RawSignals {
    cmpGlobals: string[];
    fingerprint: { audioContext: number; canvasToDataURL: number };
    iframes: number;
    shadowRoots: number;
    tcStrings: { name: string; source: "cookie" | "local" | "session"; value: string }[];
}

interface CollectSignalsArgs {
    /** The regular expression source that recognises a consent string entry name (`consent/consent-signal.ts`). */
    consentSignalPattern: string;
}

/**
 * Reads the technical consent surface inside the page: which known CMP API globals exist, how many open shadow roots and
 * iframes the document has, the fingerprint counters of the init script, and consent strings from local and session
 * storage (capped at 4096 characters each). Browser cookies are read from the cookie jar separately. It stores no values
 * of other storage entries and changes nothing.
 */
const collectSignals = (args: CollectSignalsArgs): RawSignals => {
    /* eslint-disable @typescript-eslint/no-unsafe-type-assertion, unicorn/prefer-dom-node-dataset -- it reads globals the page defines */
    const win = window as unknown as Record<string, unknown>;
    const probe = (win.__lanthariProbe ?? {}) as { audioContext?: number; canvasToDataURL?: number };
    const CMP_NAMES = [
        "__tcfapi",
        "__gpp",
        "Cookiebot",
        "OneTrust",
        "UC_UI",
        "Usercentrics",
        "Didomi",
        "klaro",
        "__cmp",
        "__cmpapi",
        "CookieYes",
        "CookieFirst",
        "Osano",
        "iubenda",
        "axeptio",
    ];
    const cmpGlobals = CMP_NAMES.filter((name) => {
        try {
            return typeof win[name] !== "undefined";
        } catch {
            return false;
        }
    });
    const elements = document.querySelectorAll("*");
    const limit = Math.min(elements.length, 3000);
    let shadowRoots = 0;

    for (let index = 0; index < limit; index += 1) {
        if (elements[index]?.shadowRoot) {
            shadowRoots += 1;
        }
    }

    const tcStrings: { name: string; source: "cookie" | "local" | "session"; value: string }[] = [];
    const CONSENT_NAME = new RegExp(args.consentSignalPattern, "i");

    const addStorage = (kind: "local" | "session"): void => {
        try {
            const storage = kind === "local" ? localStorage : sessionStorage;

            for (let index = 0; index < Math.min(storage.length, 100); index += 1) {
                const key = storage.key(index);

                if (key !== null && CONSENT_NAME.test(key) && tcStrings.length < 12) {
                    tcStrings.push({ name: key.slice(0, 200), source: kind, value: (storage.getItem(key) ?? "").slice(0, 4096) });
                }
            }
        } catch {
            // The page blocks this store.
        }
    };

    addStorage("local");
    addStorage("session");

    return {
        cmpGlobals,
        fingerprint: { audioContext: probe.audioContext ?? 0, canvasToDataURL: probe.canvasToDataURL ?? 0 },
        iframes: document.querySelectorAll("iframe").length,
        shadowRoots,
        tcStrings,
    };
};

export type { CollectArgs, CollectSignalsArgs, RawButton, RawFacts, RawSignals };
export { collectPage, collectSignals, collectStorage };
