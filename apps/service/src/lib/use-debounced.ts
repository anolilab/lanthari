import { useEffect, useState } from "react";

/** `value`, once it has held still for `delayMs`: a search box waits for typing to stop before it asks the server. */
export const useDebounced = <T>(value: T, delayMs: number): T => {
    const [settled, setSettled] = useState(value);

    useEffect(() => {
        const timer = setTimeout(() => {
            setSettled(value);
        }, delayMs);

        return () => {
            clearTimeout(timer);
        };
    }, [value, delayMs]);

    return settled;
};

/** The clock, advanced every `everyMs`: a timed suspension that lapses has to read "aktiv" again without a reload. */
export const useNow = (everyMs: number): number => {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const timer = setInterval(() => {
            setNow(Date.now());
        }, everyMs);

        return () => {
            clearInterval(timer);
        };
    }, [everyMs]);

    return now;
};
