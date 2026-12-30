import { useCallback, useSyncExternalStore } from "react";

/** Whether the media query matches. The server renders as if it does not; the wide form of a page appears after hydration. */
export const useMediaQuery = (query: string): boolean =>
    useSyncExternalStore(
        useCallback(
            (onChange: () => void) => {
                const list = globalThis.matchMedia(query);

                list.addEventListener("change", onChange);

                return () => list.removeEventListener("change", onChange);
            },
            [query],
        ),
        () => globalThis.matchMedia(query).matches,
        () => false,
    );
