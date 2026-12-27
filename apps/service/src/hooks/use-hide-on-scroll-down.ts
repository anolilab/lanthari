import type { RefObject } from "react";
import { useEffect } from "react";

/**
 * Marks `ref`'s element with `data-hidden` while the page scrolls down, for browsers without scroll-state container
 * queries (`globals.css` hides `.site-header` with one where it is supported, and this does nothing there). It writes the
 * attribute directly, so scrolling never re-renders the header.
 */
export const useHideOnScrollDown = (ref: RefObject<HTMLElement | null>): void => {
    useEffect(() => {
        const element = ref.current;

        if (!element || CSS.supports("container-type", "scroll-state")) {
            return undefined;
        }

        let lastY = window.scrollY;

        const onScroll = (): void => {
            // Clamped, so rubber-band overscroll at either end does not flip the direction.
            const y = Math.max(0, Math.min(window.scrollY, document.documentElement.scrollHeight - window.innerHeight));

            if (y === lastY) {
                return;
            }

            // Hide only past the header's own height, so it does not flicker near the top.
            element.toggleAttribute("data-hidden", y > lastY && y > element.offsetHeight);
            lastY = y;
        };

        window.addEventListener("scroll", onScroll, { passive: true });

        return () => window.removeEventListener("scroll", onScroll);
    }, [ref]);
};
