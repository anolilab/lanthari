import type { I18n, Locale } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { AnyRouter } from "@tanstack/react-router";
import type { PropsWithChildren } from "react";

import { dynamicActivate } from "./client";

type AdditionalOptions = {
    WrapProvider?: (properties: PropsWithChildren) => React.JSX.Element;
};

// Only the locale crosses over. Serialising the catalog put every translated string of the site, legal pages
// included, into every page's HTML (~40 KB gzipped); the client loads the same catalog as a cached chunk instead.
interface DehydratedI18n {
    dehydratedI18n: {
        locale: Locale;
    };
}

export type ValidateRouter<TRouter extends AnyRouter> =
    NonNullable<TRouter["options"]["context"]> extends {
        i18n: I18n;
    }
        ? TRouter
        : never;

// `TRouter & ValidateRouter<TRouter>` rather than only `ValidateRouter<TRouter>`: TypeScript cannot infer a
// type parameter through a conditional type, so it fell back to AnyRouter and erased every route's types.
export const routerWithLingui = <TRouter extends AnyRouter>(
    router: TRouter & ValidateRouter<TRouter>,
    i18n: I18n,
    additionalOptions?: AdditionalOptions,
): TRouter => {
    const ogOptions = router.options;

    // Wrappers render only when set: falling back to <Fragment> made dev tooling that stamps attributes on every JSX
    // element (data-vdt-source) pass an invalid prop to React.Fragment.
    const Wrap = ({ children }: PropsWithChildren) => {
        const OuterWrapper = additionalOptions?.WrapProvider;
        const OGWrap = ogOptions.Wrap;
        const inner = <I18nProvider i18n={i18n}>{OGWrap ? <OGWrap>{children}</OGWrap> : children}</I18nProvider>;

        return OuterWrapper ? <OuterWrapper>{inner}</OuterWrapper> : inner;
    };

    const dehydrate = async (): Promise<DehydratedI18n> => {
        const ogDehydrated: unknown = await ogOptions.dehydrate?.();

        return {
            ...(typeof ogDehydrated === "object" && ogDehydrated),
            dehydratedI18n: {
                locale: i18n.locale,
            },
        };
    };

    const hydrate = async (dehydrated: DehydratedI18n): Promise<void> => {
        const ogHydrated: unknown = ogOptions.hydrate?.(dehydrated);

        // The router awaits hydrate before its first render, so the strings are in place before React hydrates.
        await Promise.all([ogHydrated, dynamicActivate(i18n, dehydrated.dehydratedI18n.locale)]);
    };

    // Same plugin pattern as routerWithQueryClient: the router instance passed in is configured in place.
    // eslint-disable-next-line no-param-reassign -- this plugin exists to extend the given router's options
    router.options = {
        ...router.options,
        context: {
            ...ogOptions.context,
            i18n,
        },
        Wrap,
        ...(router.isServer ? { dehydrate } : { hydrate }),
    };

    return router;
};
