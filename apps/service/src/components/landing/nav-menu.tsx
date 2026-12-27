import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { ArrowRightIcon, BlocksIcon, BotIcon, FileTextIcon, HistoryIcon, MenuIcon, PlugIcon, SearchIcon, ShieldCheckIcon, UsersIcon, XIcon } from "lucide-react";
import type { ReactElement, ReactNode, RefObject } from "react";

import { PageLink } from "~/components/pages/page-link";
import { authClient } from "~/auth-client";
import { LocaleSwitch } from "~/components/app/locale-switch";
import { SeverityMark } from "~/components/app/marks";
import { blogIndexElement } from "~/components/blog/blog-links";
import { TOPIC_ICONS, TopicIndexLink, topicIndexElement, topicLinkElement } from "~/components/topics/topic-links";
import { TOPIC_LIST } from "~/components/topics/topics";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "~/components/ui/accordion";
import { buttonVariants } from "~/components/ui/button-variants";
import {
    NavigationMenu,
    NavigationMenuContent,
    NavigationMenuItem,
    NavigationMenuLink,
    NavigationMenuList,
    NavigationMenuTrigger,
} from "~/components/ui/navigation-menu";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "~/components/ui/sheet";
import { useSiteFlags } from "~/hooks/use-site-flags";
import { toBlogLocale } from "~/lib/blog/posts";
import type { BlogLocale } from "~/lib/blog/posts";
import { SIGNED_IN_HOME } from "~/lib/signed-in-redirect";
import { AGENT_SECTION, INTEGRATION_SECTION, sectionLinked, TOPIC_SECTION } from "~/lib/sections";
import { cn } from "~/lib/utils";

import { Photo } from "./page-sheet";
import { SignUpLink } from "./sign-up-link";

/** An entry of the product menu: where it goes (`link` is the element the menu's link renders as), what it is called and, for a card, what it says. */
interface Destination {
    description?: MessageDescriptor;
    icon: LucideIcon;
    link: ReactElement;
    title: MessageDescriptor;
}

/** What the product does: each entry names a block of the start page. */
const FEATURES: ReadonlyArray<Destination> = [
    {
        description: msg`Was gesehen wurde und worauf es sich stützt.`,
        icon: ShieldCheckIcon,
        link: <PageLink hash="beobachtungen" page="home" />,
        title: msg`Beobachtungen mit Grundlage`,
    },
    { description: msg`Jeder Lauf im Vergleich mit dem davor.`, icon: HistoryIcon, link: <PageLink hash="verlauf" page="home" />, title: msg`Verlauf` },
    { description: msg`Mail, Chat, Webhook und API.`, icon: PlugIcon, link: <PageLink hash="channels" page="home" />, title: msg`Anbindung` },
];

/** For whom the product is: the same pages by what the visitor wants to do. */
const AUDIENCES: ReadonlyArray<Destination> = [
    {
        description: msg`Einmal prüfen oder dauerhaft im Blick behalten.`,
        icon: SearchIcon,
        link: <PageLink hash="check" page="home" />,
        title: msg`Eine eigene Website`,
    },
    {
        description: msg`Eine Organisation, Rollen, White Label.`,
        icon: UsersIcon,
        link: <PageLink hash="agenturen" page="home" />,
        title: msg`Agenturen und ihre Kunden`,
    },
    { description: msg`Die Pläne im Vergleich.`, icon: FileTextIcon, link: <PageLink hash="pricing" page="home" />, title: msg`Preise ansehen` },
];

/** The entries next to the product menu, in the order of the bar. The blog's address depends on the visitor's language. */
const barLinks = (locale: BlogLocale): Array<{ label: MessageDescriptor; link: ReactElement }> => [
    { label: msg`Für Agenturen`, link: <PageLink hash="agenturen" page="home" /> },
    { label: msg`Preise`, link: <PageLink hash="pricing" page="home" /> },
    { label: msg`Blog`, link: blogIndexElement(locale) },
    { label: msg`Regelwerk`, link: <PageLink page="ruleset-changes" /> },
];

/** In the product menu the example report is a card; the phone's menu has no cards, so it lists it with the links. */
const EXAMPLE_REPORT = { label: msg`Beispielbericht`, link: <PageLink page="example-report" /> };

const barItem =
    "text-body-sm text-muted-foreground hover:text-foreground focus:text-foreground h-11 rounded-none bg-transparent px-4 font-medium hover:bg-transparent focus:bg-transparent";

const MenuLink = ({ item }: { item: Destination }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <NavigationMenuLink className="grid grid-cols-[2.25rem_1fr] items-start gap-3 rounded-none p-3" render={item.link}>
            <span className="bg-card grid size-9 place-items-center border">
                <item.icon aria-hidden="true" className="size-4.5" />
            </span>
            {item.description === undefined ? (
                <span className="text-body-sm self-center font-semibold">{i18n._(item.title)}</span>
            ) : (
                <span>
                    <span className="text-body-sm block font-semibold">{i18n._(item.title)}</span>
                    <span className="text-caption text-muted-foreground block leading-snug font-normal">{i18n._(item.description)}</span>
                </span>
            )}
        </NavigationMenuLink>
    );
};

const MenuColumn = ({ children, items, title }: { children?: ReactNode; items: ReadonlyArray<Destination>; title: ReactNode }): ReactNode => (
    <section className="px-6 py-6">
        <h3 className="text-caption text-dim mb-2 px-3 font-medium">{title}</h3>
        <ul>
            {items.map((item) => (
                <li key={item.title.id}>
                    <MenuLink item={item} />
                </li>
            ))}
            {children}
        </ul>
    </section>
);

/**
 * The entries whose address depends on the visitor's language, built once for both menus: the integrations page, and behind a switch the agent page while the MCP server is on, and one entry per topic while
 * the topic pages are linked (`TOPIC_PAGES_INDEXED`). They point into the section of the visitor's language.
 */
const useSwitchedDestinations = (): { agents: Destination[]; integrations: Destination; locale: BlogLocale; topics: Destination[] } => {
    const { i18n } = useLingui();
    const flags = useSiteFlags();
    const locale = toBlogLocale(i18n.locale);

    return {
        agents: sectionLinked(AGENT_SECTION, flags)
            ? [{ description: msg`MCP-Server für Coding-Agenten.`, icon: BotIcon, link: <a href={AGENT_SECTION.path(locale)} />, title: AGENT_SECTION.label }]
            : [],
        integrations: { description: msg`ChatGPT, Claude, Slack und CI, Schritt für Schritt.`, icon: BlocksIcon, link: <a href={INTEGRATION_SECTION.path(locale)} />, title: INTEGRATION_SECTION.label },
        locale,
        topics: sectionLinked(TOPIC_SECTION, flags) ? TOPIC_LIST.map((topic) => ({ icon: TOPIC_ICONS[topic.id], link: topicLinkElement(locale, topic.id), title: topic.navTitle })) : [],
    };
};

/** The sample report in the menu: two real-looking lines in a card on the photographic field, with the way to the whole report. */
const ReportPreview = (): ReactNode => (
    <NavigationMenuLink className="bg-background grid grid-rows-[1fr_auto] items-stretch rounded-none border-s p-0" render={<PageLink page="example-report" />}>
        <Photo className="grid min-h-48 content-center overflow-clip p-5" tone="mist">
            <span className="bg-card text-caption block border shadow-[0_16px_36px_-18px_rgb(60_30_10/0.4)]">
                <span className="flex items-baseline gap-2 border-b px-3 py-2">
                    <SeverityMark level="hoch" />
                    <span className="font-semibold">
                        <Trans>hoch</Trans>
                    </span>
                    <span className="text-muted-foreground">
                        <Trans>Anfrage an einen Drittanbieter vor der Auswahl im Banner.</Trans>
                    </span>
                </span>
                <span className="flex items-baseline gap-2 px-3 py-2">
                    <SeverityMark level="mittel" />
                    <span className="font-semibold">
                        <Trans>mittel</Trans>
                    </span>
                    <span className="text-muted-foreground">
                        <Trans>Die Datenschutzerklärung nennt Matomo nicht.</Trans>
                    </span>
                </span>
            </span>
        </Photo>
        <span className="bg-card flex items-center justify-between gap-4 border-t px-5 py-4">
            <span>
                <span className="text-body-sm block font-semibold">
                    <Trans>Beispielbericht</Trans>
                </span>
                <span className="text-caption text-muted-foreground block font-normal">
                    <Trans>So sieht ein Ergebnis aus.</Trans>
                </span>
            </span>
            <ArrowRightIcon aria-hidden="true" className="size-4 shrink-0" />
        </span>
    </NavigationMenuLink>
);

/** The panel's grid by the number of columns, written out so Tailwind finds the classes: the product columns, then the sample report. */
const PANEL_COLUMNS: Record<number, string> = { 3: "grid-cols-[1.1fr_1fr_1.1fr]", 4: "grid-cols-[1.1fr_1fr_1fr_1.1fr]" };

/**
 * The bar's centre: "Produkt" opens one wide panel under the bar, the other entries are links. `anchor` is the bar, so the
 * panel is as wide as the bar and sits right under it however far the trigger is from the middle.
 */
export const DesktopNav = ({ anchor }: { anchor: RefObject<HTMLElement | null> }): ReactNode => {
    const { i18n, t } = useLingui();
    const { agents, integrations, locale, topics } = useSwitchedDestinations();
    const columns = [
        { items: [...FEATURES, integrations, ...agents], key: "features", title: <Trans>Funktionen</Trans> },
        ...(topics.length === 0
            ? []
            : [
                  {
                      children: (
                          <li>
                              <TopicIndexLink className="text-body-sm text-muted-foreground hover:text-foreground flex min-h-11 items-center px-3 font-medium underline-offset-[0.2em] hover:underline" locale={locale}>
                                  {i18n._(TOPIC_SECTION.label)}
                              </TopicIndexLink>
                          </li>
                      ),
                      items: topics,
                      key: "topics",
                      title: <Trans>Themen</Trans>,
                  },
              ]),
        { items: AUDIENCES, key: "audiences", title: <Trans>Für wen</Trans> },
    ];

    return (
        <NavigationMenu align="center" anchor={anchor} aria-label={t`Hauptnavigation`} className="hidden min-[1200px]:flex" sideOffset={0}>
            <NavigationMenuList className="gap-1">
                <NavigationMenuItem>
                    <NavigationMenuTrigger className={barItem}>
                        <Trans>Produkt</Trans>
                    </NavigationMenuTrigger>
                    <NavigationMenuContent className={cn("grid w-[min(77.5rem,100vw-1.5rem)] p-0", PANEL_COLUMNS[columns.length + 1])}>
                        {columns.map(({ children, items, key, title }) => (
                            <MenuColumn items={items} key={key} title={title}>
                                {children}
                            </MenuColumn>
                        ))}
                        <ReportPreview />
                    </NavigationMenuContent>
                </NavigationMenuItem>
                {barLinks(locale).map((link) => (
                    <NavigationMenuItem key={link.label.id}>
                        <NavigationMenuLink className={cn(barItem, "inline-flex items-center")} render={link.link}>
                            {i18n._(link.label)}
                        </NavigationMenuLink>
                    </NavigationMenuItem>
                ))}
            </NavigationMenuList>
        </NavigationMenu>
    );
};

const sheetLink = "text-body-md flex min-h-12 items-center border-b px-4 font-medium";

/** One entry of the product group in the phone's menu; it closes the sheet. */
const SheetItem = ({ children, link }: { children: ReactNode; link: ReactElement }): ReactNode => (
    <li>
        <SheetClose className="text-body-sm text-muted-foreground flex min-h-11 w-full items-center px-7 text-start" render={link}>
            {children}
        </SheetClose>
    </li>
);

/** The phone's menu: a sheet from the right, with the product group folded open or shut. It closes on a link, on Escape and on a tap beside it. */
export const MobileNav = (): ReactNode => {
    const { i18n, t } = useLingui();
    const { agents, integrations, locale, topics } = useSwitchedDestinations();
    const { data: session } = authClient.useSession();

    return (
        <Sheet>
            <SheetTrigger aria-label={t`Menü`} className="border-edge grid size-11 place-items-center border min-[1200px]:hidden">
                <MenuIcon aria-hidden="true" className="size-6" />
            </SheetTrigger>
            <SheetContent className="gap-0 p-0" showCloseButton={false} side="right">
                <div className="flex min-h-14 items-center justify-between border-b ps-4">
                    <SheetTitle className="font-title text-title font-semibold">
                        <Trans>Menü</Trans>
                    </SheetTitle>
                    <SheetClose aria-label={t`Schließen`} className="grid size-14 place-items-center -outline-offset-2">
                        <XIcon aria-hidden="true" className="size-5" />
                    </SheetClose>
                </div>
                <SheetDescription className="sr-only">
                    <Trans>Die Seiten dieses Angebots.</Trans>
                </SheetDescription>
                <nav aria-label={t`Hauptnavigation`} className="flex-1 overflow-y-auto [&_a:focus-visible]:-outline-offset-2">
                    <Accordion>
                        <AccordionItem value="produkt">
                            <AccordionTrigger className="text-body-md min-h-12 items-center rounded-none border-0 px-4 py-0 hover:no-underline">
                                <Trans>Produkt</Trans>
                            </AccordionTrigger>
                            <AccordionContent className="[&_a]:no-underline">
                                <ul className="bg-background border-t py-1">
                                    {[...FEATURES, ...AUDIENCES, integrations, ...agents].map((item) => (
                                        <SheetItem key={item.title.id} link={item.link}>
                                            {i18n._(item.title)}
                                        </SheetItem>
                                    ))}
                                    {topics.length > 0 ? (
                                        <>
                                            <li className="text-caption text-muted-foreground px-7 pt-3 pb-1 font-semibold">
                                                <Trans>Themen</Trans>
                                            </li>
                                            {topics.map((item) => (
                                                <SheetItem key={item.title.id} link={item.link}>
                                                    {i18n._(item.title)}
                                                </SheetItem>
                                            ))}
                                            <SheetItem link={topicIndexElement(locale)}>
                                                {i18n._(TOPIC_SECTION.label)}
                                            </SheetItem>
                                        </>
                                    ) : undefined}
                                </ul>
                            </AccordionContent>
                        </AccordionItem>
                    </Accordion>
                    <ul>
                        {[...barLinks(locale).slice(0, 2), EXAMPLE_REPORT, ...barLinks(locale).slice(2)].map((link) => (
                            <li key={link.label.id}>
                                <SheetClose className={cn(sheetLink, "w-full")} render={link.link}>
                                    {i18n._(link.label)}
                                </SheetClose>
                            </li>
                        ))}
                    </ul>
                </nav>
                <div className="grid gap-3 border-t p-4">
                    <div className="flex items-center justify-between">
                        <LocaleSwitch compact />
                        {session ? undefined : (
                            <SheetClose className="text-body-sm inline-flex min-h-11 items-center font-medium" render={<Link params={{ view: "sign-in" }} to="/auth/$view" />}>
                                <Trans>Anmelden</Trans>
                            </SheetClose>
                        )}
                    </div>
                    {session ? (
                        <SheetClose className={cn(buttonVariants(), "w-full")} render={<Link to={SIGNED_IN_HOME} />}>
                            <Trans>Dashboard</Trans>
                        </SheetClose>
                    ) : (
                        <SheetClose className={cn(buttonVariants(), "w-full")} render={<SignUpLink />}>
                            <Trans>Konto anlegen</Trans>
                        </SheetClose>
                    )}
                </div>
            </SheetContent>
        </Sheet>
    );
};
