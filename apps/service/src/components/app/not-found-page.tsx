import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { toBlogLocale } from "~/lib/blog/posts";
import { supportPath } from "~/lib/support/entries";
import { PageLink } from "~/components/pages/page-link";
import { LegalFooter } from "~/components/landing/focus-frame";
import { Brand } from "~/components/landing/landing-chrome";
import { SkipLink } from "~/components/landing/public-frame";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import type { DitherPalette } from "~/lib/dither";
import { DitherShader } from "~/lib/dither";
import { LocaleSwitch } from "./locale-switch";
import { Lantern } from "./marks";

/** The light of the flame, from nothing at the rim to vermilion at the heart; it breathes a little. */
const GLOW = `
float field(vec2 uv, vec2 res, float t) {
  vec2 p = vec2((uv.x - 0.5) * res.x / res.y, uv.y - 0.46);
  float radius = 0.27 + 0.012 * sin(t * 2.1) + 0.007 * sin(t * 5.3);
  return clamp(1.12 * exp(-dot(p, p) / (radius * radius)) - 0.07, 0.0, 1.0);
}
`;
const GLOW_COLOURS = ["transparent", "--field-candle", "--field-persimmon", "--field-vermilion"] as const satisfies DitherPalette;

/** How far the eyes go towards the pointer, in the units of the drawing. */
const REACH = 11;

/** Lets the eyes of the spirit in the returned element follow the pointer. It writes two variables, so nothing renders again; without motion they stay. */
const useWatchfulEyes = () => {
    const room = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const element = room.current;

        if (element === null || globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            return undefined;
        }

        const look = ({ clientX, clientY }: PointerEvent): void => {
            const { height, left, top, width } = element.getBoundingClientRect();
            const x = clientX - left - width / 2;
            const y = clientY - top - height / 2;
            const distance = Math.max(Math.hypot(x, y), 1);
            const reach = Math.min(distance / 20, REACH) / distance;

            element.style.setProperty("--look-x", `${x * reach}px`);
            element.style.setProperty("--look-y", `${y * reach}px`);
        };

        globalThis.addEventListener("pointermove", look, { passive: true });

        return () => globalThis.removeEventListener("pointermove", look);
    }, []);

    return room;
};

const footLink = "text-body-sm text-muted-foreground inline-flex min-h-11 items-center underline underline-offset-[0.2em] [@media(hover:hover)]:hover:text-foreground";

/**
 * An address that leads nowhere: the whole page is a dark room (`.lights-out` in `lanthari-theme.css`) in which only the spirit's eyes show, and a
 * button lights its flame. The ways on do not need the light.
 */
export const NotFoundPage = (): ReactNode => {
    const { i18n } = useLingui();
    const [lit, setLit] = useState(false);
    const room = useWatchfulEyes();

    return (
        <div className="lanthari-theme lights-out flex min-h-dvh flex-col overflow-x-clip">
            <SkipLink />
            <header className="max-w-sheet mx-auto w-full px-3 pt-3">
                <div className="flex min-h-15 items-center justify-between px-4 min-[375px]:px-6">
                    <Brand />
                    <LocaleSwitch compact />
                </div>
            </header>
            <main className="max-w-sheet mx-auto isolate grid w-full flex-1 content-center p-3 min-[900px]:grid-cols-[1.15fr_1fr]" id="main" tabIndex={-1}>
                <div className="z-1 grid content-center gap-5 px-4 pb-8 min-[375px]:px-6 min-[900px]:py-14">
                    <h1 className="font-display text-[clamp(2rem,1.2rem+2.6vw,3rem)] leading-[1.08] font-medium tracking-[-0.035em] text-balance">
                        {lit ? <Trans>Hier ist trotzdem nichts.</Trans> : <Trans>Hier brennt kein Licht.</Trans>}
                    </h1>
                    <p className="text-muted-foreground max-w-[36ch] text-pretty">
                        <Trans>
                            <strong className="text-foreground font-medium">Diese Seite gibt es nicht.</strong> Vielleicht ist die Adresse vertippt, oder die
                            Seite wurde verschoben.
                        </Trans>
                    </p>
                    <div className="mt-2 flex flex-wrap gap-3">
                        <PageLink className={buttonVariants()} page="home">
                            <Trans>Zur Startseite</Trans>
                        </PageLink>
                        <Button onClick={() => setLit((on) => !on)} type="button" variant="outline">
                            {lit ? <Trans>Licht löschen</Trans> : <Trans>Licht machen</Trans>}
                        </Button>
                    </div>
                    <p className="flex flex-wrap gap-x-6">
                        <Link className={footLink} to="/dashboard">
                            <Trans>Zur Übersicht</Trans>
                        </Link>
                        <PageLink className={footLink} page="check">
                            <Trans>Eine Website kostenlos prüfen</Trans>
                        </PageLink>
                        <a className={footLink} href={supportPath(toBlogLocale(i18n.locale))}>
                            <Trans>Hilfe</Trans>
                        </a>
                    </p>
                </div>
                <div className="not-found-room relative -order-1 grid min-h-60 place-items-center min-[900px]:order-none min-[900px]:min-h-[30rem]" data-lit={lit} ref={room}>
                    <DitherShader animate={lit} aria-hidden="true" className="not-found-glow pointer-events-none absolute inset-0 -mx-[20%]" field={GLOW} palette={GLOW_COLOURS} />
                    <Lantern className="relative h-48 min-[900px]:h-72" glow />
                </div>
            </main>
            <LegalFooter />
        </div>
    );
};
