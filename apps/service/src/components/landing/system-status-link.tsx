import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { fetchSystemState } from "~/functions/system-status";
import { SYSTEM_STATUS_URL } from "~/lib/system-status";
import type { SystemState } from "~/lib/system-status";

const DOT: Record<SystemState, string> = {
    down: "text-destructive",
    planned: "text-edge",
    slow: "text-state-slow",
    unknown: "text-edge",
    works: "text-state-works",
};

/** What stands after "Systemstatus", as the colour alone must not tell the state. */
const WORD: Record<SystemState, ReactNode> = {
    down: <Trans>Störung</Trans>,
    planned: <Trans>Wartung</Trans>,
    slow: <Trans>eingeschränkt</Trans>,
    unknown: undefined,
    works: <Trans>alles funktioniert</Trans>,
};

/** The way to the status page, with a dot for what it says now. The dot is grey until the answer is there, and it is asked for only once the footer is seen. */
export const SystemStatusLink = (): ReactNode => {
    const link = useRef<HTMLAnchorElement>(null);
    const [state, setState] = useState<SystemState>("unknown");

    useEffect(() => {
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                observer.disconnect();
                fetchSystemState().then(setState, () => undefined);
            }
        });

        if (link.current) {
            observer.observe(link.current);
        }

        return () => {
            observer.disconnect();
        };
    }, []);

    return (
        <a
            className="text-body-sm inline-flex min-h-8 items-center gap-2 underline-offset-[0.2em] hover:underline pointer-coarse:min-h-11"
            data-state={state}
            href={SYSTEM_STATUS_URL}
            ref={link}
            rel="noopener"
        >
            {/* The theme has square corners everywhere, and this is a lamp, so its roundness is written out. */}
            <svg aria-hidden="true" className={`size-4 shrink-0 fill-current ${DOT[state]}`} viewBox="0 0 16 16">
                <circle cx="8" cy="8" opacity="0.2" r="7" />
                <circle cx="8" cy="8" r="3.5" />
            </svg>
            <span>
                <Trans>Systemstatus</Trans>
                {/* That all works is the normal case, so only a screen reader hears it. */}
                {WORD[state] === undefined ? undefined : <span className={state === "works" ? "sr-only" : undefined}>: {WORD[state]}</span>}
            </span>
        </a>
    );
};
