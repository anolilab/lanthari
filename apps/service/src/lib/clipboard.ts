import { useEffect, useState } from "react";

/** Puts the text on the clipboard; false when the browser refuses (no permission, or the click is too long ago). */
export const copyText = async (text: string): Promise<boolean> => {
    try {
        await globalThis.navigator.clipboard.writeText(text);

        return true;
    } catch {
        return false;
    }
};

/**
 * Copies text and remembers that it did, for the "Kopiert" on the button: `copied` is `false` until a copy worked, then `true` (or the `key` of
 * the button that was clicked, when one list has many buttons). With `ms` it clears itself, so no stale "Kopiert" stays and a second click restarts
 * the time; without it, it stays until `clear`. `copy` resolves to whether the browser let it.
 */
export const useCopied = <Key = true>(ms?: number): [copied: Key | false, copy: (text: string, key?: Key) => Promise<boolean>, clear: () => void] => {
    const [copied, setCopied] = useState<Key | false>(false);

    useEffect(() => {
        if (ms === undefined || copied === false) {
            return undefined;
        }

        const timer = setTimeout(() => setCopied(false), ms);

        return () => clearTimeout(timer);
    }, [copied, ms]);

    const copy = async (text: string, key: Key = true as Key): Promise<boolean> => {
        const ok = await copyText(text);

        setCopied(ok ? key : false);

        return ok;
    };

    return [copied, copy, () => setCopied(false)];
};
