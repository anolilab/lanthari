import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { DesktopNav, MobileNav } from "../../src/components/landing/nav-menu";
import { SiteFooter } from "../../src/components/landing/site-footer";
import { messages as english } from "../../src/locales/en/messages.po";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";

/**
 * What the footer and the two menus render for every language and every combination of the two switches, pinned as markup so the way the links
 * are listed can change without the page changing. The menus' popups only mount once opened, which markup rendered on the server never is: the
 * three primitives are replaced by wrappers that mount their content and render a `render` element around its children the way the real ones do.
 */

vi.mock("../../src/components/ui/sheet", async () => {
    const { cloneElement, createElement: h } = await import("react");
    const wrap = (tag: string) => (props: { children?: ReactNode; className?: string; render?: React.ReactElement }) =>
        props.render === undefined
            ? h(tag, { className: props.className }, props.children)
            : cloneElement(props.render, { className: props.className }, props.children);

    return {
        Sheet: wrap("div"),
        SheetClose: wrap("button"),
        SheetContent: wrap("div"),
        SheetDescription: wrap("p"),
        SheetTitle: wrap("h2"),
        SheetTrigger: wrap("button"),
    };
});

vi.mock("../../src/components/ui/accordion", async () => {
    const { createElement: h } = await import("react");
    const wrap = (tag: string) => (props: { children?: ReactNode; className?: string }) => h(tag, { className: props.className }, props.children);

    return { Accordion: wrap("div"), AccordionContent: wrap("div"), AccordionItem: wrap("div"), AccordionTrigger: wrap("button") };
});

vi.mock("../../src/components/ui/navigation-menu", async () => {
    const { cloneElement, createElement: h } = await import("react");
    const wrap = (tag: string) => (props: { children?: ReactNode; className?: string; render?: React.ReactElement }) =>
        props.render === undefined
            ? h(tag, { className: props.className }, props.children)
            : cloneElement(props.render, { className: props.className }, props.children);

    return {
        NavigationMenu: wrap("nav"),
        NavigationMenuContent: wrap("div"),
        NavigationMenuItem: wrap("div"),
        NavigationMenuLink: wrap("a"),
        NavigationMenuList: wrap("div"),
        NavigationMenuTrigger: wrap("button"),
    };
});

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };

const render = async (node: ReactNode, locale: "de" | "en", flags: { agents: boolean; topics: boolean }): Promise<string> => {
    const root = createRootRoute({
        component: () => node,
        loader: () => ({ agentAccess: { enabled: flags.agents, origin: flags.agents ? "https://app.example" : "" }, topicPagesIndexed: flags.topics }),
    });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: ["/"] }),
        routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    // One tag per line so a changed link shows as one changed line; the footer's year is the one thing that moves on its own.
    return renderToString(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(ConsentManagerProvider, undefined, createElement(RouterProvider, { router }))))
        .replaceAll("<!-- -->", "")
        .replaceAll(/© \d{4}/gu, "© YEAR")
        .replaceAll("><", ">\n<");
};

const FLAG_SETS = [
    ["both off", { agents: false, topics: false }],
    ["agents only", { agents: true, topics: false }],
    ["topics only", { agents: false, topics: true }],
    ["both on", { agents: true, topics: true }],
] as const;

describe("the footer and the menus", () => {
    for (const locale of ["de", "en"] as const) {
        for (const [name, flags] of FLAG_SETS) {
            it(`render the same footer in ${locale} with ${name}`, async () => {
                expect(await render(createElement(SiteFooter), locale, flags)).toMatchSnapshot();
            });

            it(`render the same opened menus in ${locale} with ${name}`, async () => {
                const menus = createElement("div", undefined, createElement(DesktopNav, { anchor: { current: null } }), createElement(MobileNav));

                expect(await render(menus, locale, flags)).toMatchSnapshot();
            });
        }
    }
});
