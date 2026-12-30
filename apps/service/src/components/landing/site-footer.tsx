import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useId } from "react";

import { PageLink } from "~/components/pages/page-link";
import { CookieSettingsButton } from "~/components/app/cookie-settings-button";
import { LocaleSwitch } from "~/components/app/locale-switch";
import { BlogIndexLink } from "~/components/blog/blog-links";
import { ComparisonIndexLink } from "~/components/comparison/comparison-links";
import { TopicIndexLink, TopicPageLink } from "~/components/topics/topic-links";
import { TOPIC_LIST } from "~/components/topics/topics";
import { buttonVariants } from "~/components/ui/button-variants";
import { SERVICE_NAME } from "~/brand";
import { useSiteFlags } from "~/hooks/use-site-flags";
import { toBlogLocale } from "~/lib/blog/posts";
import { AGENT_SECTION, COMPARISON_SECTION, INTEGRATION_SECTION, sectionLinked, SUPPORT_SECTION, TOPIC_SECTION } from "~/lib/sections";

import { AnolilabMark } from "./anolilab-mark";
import { Brand } from "./landing-chrome";
import { DitherField } from "./dither-field";
import { SignUpLink } from "./sign-up-link";
import { SystemStatusLink } from "./system-status-link";

const footLink = "group/foot text-body-md text-foreground inline-flex min-h-9 items-center pointer-coarse:min-h-11";

/** The small orange square that slides in before a footer link's label on hover and on keyboard focus. */
const FootMarker = (): ReactNode => (
    <span
        aria-hidden="true"
        className="bg-tick h-1.75 w-0 transition-[width,margin] duration-200 group-hover/foot:me-2 group-hover/foot:w-1.75 group-focus-visible/foot:me-2 group-focus-visible/foot:w-1.75 motion-reduce:transition-none"
    />
);

const LinkGroup = ({ children, title }: { children: ReactNode; title: ReactNode }): ReactNode => {
    const id = useId();

    return (
        <nav aria-labelledby={id}>
            <h2 className="font-title text-title mb-2 font-semibold" id={id}>
                {title}
            </h2>
            <ul>{children}</ul>
        </nav>
    );
};

/** The rule between two groups: a plus, the line, a plus. Only where the groups sit side by side. */
const Rule = (): ReactNode => (
    <div aria-hidden="true" className="text-tick hidden flex-col items-center pt-1 pb-14 min-[900px]:flex">
        <PlusIcon className="size-3 shrink-0" strokeWidth={1.5} />
        <i className="bg-border my-1.5 w-px flex-1" />
        <PlusIcon className="size-3 shrink-0" strokeWidth={1.5} />
    </div>
);

/** One of the two curved shoulders where the sheet's top edge steps down. Drawn in SVG, so the curve stays smooth at any width. */
const Shoulder = ({ side }: { side: "end" | "start" }): ReactNode => (
    <svg aria-hidden="true" className="h-5 w-18.5 flex-none" preserveAspectRatio="none" viewBox={side === "start" ? "0 0 74.222 20" : "0 0 73.048 20"}>
        <path
            className="fill-card"
            d={
                side === "start"
                    ? "M0 0 C4.197 0 8.369 0.66 12.361 1.958 L61.861 18.042 A40 40 0 0 0 74.222 20 L0 20 Z"
                    : "M0 20 A40 40 0 0 1 12.63 17.953 L60.418 2.047 A40 40 0 0 1 73.048 0 L73.048 20 Z"
            }
        />
    </svg>
);

/**
 * The footer: the page's dithered colour field with a very large wordmark, and a white sheet standing on it whose top
 * edge steps down in the middle. Four columns (three groups and the way to start) are divided by rules with a plus at each end.
 */
export const SiteFooter = (): ReactNode => {
    const { i18n } = useLingui();
    const flags = useSiteFlags();
    const locale = toBlogLocale(i18n.locale);
    const agents = sectionLinked(AGENT_SECTION, flags);
    const topicLinks = sectionLinked(TOPIC_SECTION, flags);

    return (
        <footer className="relative isolate bg-(--color-neutral) pb-12">
            {/* Only the picture is clipped, never the links: a visitor who widens the text spacing must not lose any. The wordmark is generated content, so it is no text of the page. */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-clip">
                <DitherField fade size={0.8} />
                <div
                    className="absolute inset-x-0 top-4 text-center text-[clamp(5rem,23vw,20.6rem)] leading-none font-bold tracking-[-0.06em] whitespace-nowrap text-white/35 select-none before:content-[attr(data-wordmark)]"
                    data-wordmark={SERVICE_NAME}
                />
            </div>
            <div className="max-w-sheet mx-auto w-full px-3 pt-[clamp(8rem,16vw,14.5rem)]">
                <div aria-hidden="true" className="hidden h-5 items-end min-[900px]:flex">
                    <div className="bg-card h-5 flex-1" />
                    <Shoulder side="start" />
                    <div className="basis-[38%]" />
                    <Shoulder side="end" />
                    <div className="bg-card h-5 flex-1" />
                </div>
                <div className="bg-card px-6 pt-14 pb-10 min-[900px]:px-16">
                    <Brand large />
                    <div className="mt-14 grid grid-cols-1 gap-x-6 gap-y-10 min-[560px]:grid-cols-2 min-[900px]:grid-cols-[1fr_12px_1fr_12px_1fr_12px_1fr] min-[900px]:gap-x-6 min-[1200px]:gap-x-10">
                        <LinkGroup title={<Trans>Produkt</Trans>}>
                            <li>
                                <PageLink className={footLink} hash="check" page="home">
                                    <FootMarker />
                                    <Trans>Seite prüfen</Trans>
                                </PageLink>
                            </li>
                            <li>
                                <PageLink className={footLink} hash="features" page="home">
                                    <FootMarker />
                                    <Trans>Funktionen</Trans>
                                </PageLink>
                            </li>
                            <li>
                                <PageLink className={footLink} hash="agenturen" page="home">
                                    <FootMarker />
                                    <Trans>Für Agenturen</Trans>
                                </PageLink>
                            </li>
                            <li>
                                <PageLink className={footLink} hash="pricing" page="home">
                                    <FootMarker />
                                    <Trans>Preise</Trans>
                                </PageLink>
                            </li>
                            <li>
                                <PageLink className={footLink} page="example-report">
                                    <FootMarker />
                                    <Trans>Beispielbericht</Trans>
                                </PageLink>
                            </li>
                            {topicLinks ? (
                                <li>
                                    <TopicIndexLink className={footLink} locale={locale}>
                                        <FootMarker />
                                        {i18n._(TOPIC_SECTION.label)}
                                    </TopicIndexLink>
                                </li>
                            ) : undefined}
                            <li>
                                <a className={footLink} href={INTEGRATION_SECTION.path(locale)}>
                                    <FootMarker />
                                    {i18n._(INTEGRATION_SECTION.label)}
                                </a>
                            </li>
                            {agents ? (
                                <li>
                                    <a className={footLink} href={AGENT_SECTION.path(locale)}>
                                        <FootMarker />
                                        {i18n._(AGENT_SECTION.label)}
                                    </a>
                                </li>
                            ) : undefined}
                            <li>
                                <BlogIndexLink className={footLink} locale={locale}>
                                    <FootMarker />
                                    <Trans>Blog</Trans>
                                </BlogIndexLink>
                            </li>
                            <li>
                                <ComparisonIndexLink className={footLink} locale={locale}>
                                    <FootMarker />
                                    {i18n._(COMPARISON_SECTION.label)}
                                </ComparisonIndexLink>
                            </li>
                            <li>
                                <a className={footLink} href={SUPPORT_SECTION.path(locale)}>
                                    <FootMarker />
                                    {i18n._(SUPPORT_SECTION.label)}
                                </a>
                            </li>
                            <li>
                                <Link className={footLink} params={{ view: "sign-in" }} to="/auth/$view">
                                    <FootMarker />
                                    <Trans>Anmelden</Trans>
                                </Link>
                            </li>
                        </LinkGroup>
                        <Rule />
                        <LinkGroup title={<Trans>Rechtliches</Trans>}>
                            <li>
                                <Link className={footLink} to="/legal-notice">
                                    <FootMarker />
                                    <Trans>Impressum</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={footLink} to="/privacy">
                                    <FootMarker />
                                    <Trans>Datenschutz</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={footLink} to="/aufsicht">
                                    <FootMarker />
                                    <Trans>Aufsicht und Datenpanne</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={footLink} to="/terms">
                                    <FootMarker />
                                    <Trans>Nutzungsbedingungen</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={footLink} to="/scanning-terms">
                                    <FootMarker />
                                    <Trans>Prüfbedingungen</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={footLink} to="/sub-processors">
                                    <FootMarker />
                                    <Trans>Unterauftragnehmer</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={footLink} to="/dpa">
                                    <FootMarker />
                                    <Trans>Auftragsverarbeitung</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={footLink} to="/right-of-withdrawal">
                                    <FootMarker />
                                    <Trans>Widerruf (Hinweis)</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={footLink} to="/accessibility">
                                    <FootMarker />
                                    <Trans>Barrierefreiheit</Trans>
                                </Link>
                            </li>
                            <li>
                                <CookieSettingsButton className={`${footLink} cursor-pointer`} icon={<FootMarker />} />
                            </li>
                        </LinkGroup>
                        <Rule />
                        <LinkGroup title={<Trans>Regelwerk</Trans>}>
                            <li>
                                <PageLink className={footLink} page="ruleset-changes">
                                    <FootMarker />
                                    <Trans>Änderungen am Regelwerk</Trans>
                                </PageLink>
                            </li>
                            <li>
                                <PageLink className={footLink} hash="rules-per-law" page="home">
                                    <FootMarker />
                                    <Trans>Regeln je Gesetz</Trans>
                                </PageLink>
                            </li>
                            <li>
                                <PageLink className={footLink} hash="checked" page="home">
                                    <FootMarker />
                                    <Trans>Was geprüft wird</Trans>
                                </PageLink>
                            </li>
                            {topicLinks
                                ? TOPIC_LIST.map((topic) => (
                                      <li key={topic.id}>
                                          <TopicPageLink className={footLink} id={topic.id} locale={locale}>
                                              <FootMarker />
                                              {i18n._(topic.linkTitle)}
                                          </TopicPageLink>
                                      </li>
                                  ))
                                : undefined}
                        </LinkGroup>
                        <Rule />
                        <div className="min-[560px]:col-span-2 min-[900px]:col-span-1">
                            <h2 className="font-title text-title mb-2 font-semibold">
                                <Trans>Loslegen</Trans>
                            </h2>
                            <p className="text-body-sm text-muted-foreground mb-5 max-w-64">
                                <Trans>Eine Adresse prüfen geht ohne Konto.</Trans>
                            </p>
                            <div className="mt-3 grid w-fit min-w-43 gap-3">
                                <PageLink className={buttonVariants()} hash="check" page="home">
                                    <Trans>Seite prüfen</Trans>
                                </PageLink>
                                <SignUpLink className={buttonVariants({ variant: "outline" })}>
                                    <Trans>Konto anlegen</Trans>
                                </SignUpLink>
                            </div>
                        </div>
                    </div>
                    <div className="mt-12 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
                        <div className="flex flex-wrap items-center gap-4">
                            <span className="font-mono text-[0.8125rem] font-medium tracking-[0.05em] uppercase">
                                © {new Date().getFullYear()} – {SERVICE_NAME}
                            </span>
                            <LocaleSwitch />
                        </div>
                        <div className="text-caption text-muted-foreground max-w-xl text-end max-[899px]:text-start">
                            <p>
                                <Trans>Website-Check mit Verlauf. Beobachtung, keine Rechtsberatung.</Trans>
                            </p>
                            <p>
                                <Trans>Beispieldaten: Namen der Websites und Zahlen in den Beispielen auf dieser Seite sind erfunden.</Trans>
                            </p>
                        </div>
                    </div>
                    <div className="mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t pt-6">
                        <SystemStatusLink />
                        <p className="text-body-sm text-muted-foreground inline-flex items-center gap-2.5">
                            <Trans>Ein Produkt von</Trans>
                            <a className="text-foreground inline-flex min-h-9 items-center gap-2 underline-offset-[0.2em] hover:underline" href="https://anolilab.com" rel="noopener">
                                <AnolilabMark className="size-5 shrink-0" />
                                <span className="font-mono text-[0.8125rem] font-semibold tracking-[0.05em] uppercase">Anolilab</span>
                            </a>
                        </p>
                    </div>
                </div>
            </div>
        </footer>
    );
};
