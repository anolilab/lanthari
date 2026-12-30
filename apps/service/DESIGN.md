---
version: alpha
name: Lanthari
description: Calm editorial system for a German website-check service. A white sheet on pale paper, hairline cells, one black figure, one red action. Observation, not verdict.
colors:
    garnet-0: "#FBE6E8"
    garnet-25: "#E8939C"
    garnet-50: "#B8283F"
    garnet-75: "#7A1027"
    garnet-100: "#330511"
    primary: "#B8283F"
    on-primary: "#FFFFFF"
    link: "#7A1027"
    on-link: "#FFFFFF"
    neutral: "#FDF5F6"
    surface: "#FFFFFF"
    on-surface: "#13181E"
    surface-inverse: "#330511"
    on-surface-inverse: "#FFFFFF"
    text-secondary: "#66696D"
    text-on-inverse-secondary: "#E8C2C6"
    rule: "#F0D9DC"
    edge: "#7D8083"
    track: "#E7E8E8"
    tint: "#FBE6E8"
    error: "#B3001B"
    on-error: "#FFFFFF"
typography:
    display:
        fontFamily: Zen Old Mincho
        fontSize: 40px
        fontWeight: 500
        lineHeight: 1.15
        letterSpacing: -0.01em
    headline:
        fontFamily: Zen Old Mincho
        fontSize: 28px
        fontWeight: 500
        lineHeight: 1.2
        letterSpacing: -0.01em
    figure:
        fontFamily: Zen Old Mincho
        fontSize: 36px
        fontWeight: 500
        lineHeight: 1
    title:
        fontFamily: Inter
        fontSize: 16px
        fontWeight: 600
        lineHeight: 1.3
    body-md:
        fontFamily: Inter
        fontSize: 16px
        fontWeight: 400
        lineHeight: 1.55
    body-sm:
        fontFamily: Inter
        fontSize: 15px
        fontWeight: 400
        lineHeight: 1.5
    caption:
        fontFamily: Inter
        fontSize: 14px
        fontWeight: 400
        lineHeight: 1.5
    label:
        fontFamily: Inter
        fontSize: 13px
        fontWeight: 600
        lineHeight: 1
        letterSpacing: 0.04em
    table-head:
        fontFamily: Inter
        fontSize: 12px
        fontWeight: 600
        lineHeight: 1.2
        letterSpacing: 0.04em
    mono:
        fontFamily: ui-monospace
        fontSize: 14px
        fontWeight: 400
        lineHeight: 1.5
rounded:
    none: 0px
    sm: 2px
    md: 4px
    lg: 6px
    xl: 8px
    full: 9999px
spacing:
    base: 16px
    u1: 4px
    u2: 8px
    u3: 16px
    u4: 24px
    u5: 32px
    u6: 48px
    u7: 64px
    control: 48px
    control-sm: 40px
    sidebar: 280px
    page-max: 1088px
components:
    page:
        backgroundColor: "{colors.neutral}"
        textColor: "{colors.on-surface}"
        typography: "{typography.body-md}"
    sidebar:
        backgroundColor: "{colors.neutral}"
        textColor: "{colors.on-surface}"
        typography: "{typography.body-sm}"
        width: "{spacing.sidebar}"
        padding: "{spacing.u3}"
    sidebar-item:
        backgroundColor: "{colors.neutral}"
        textColor: "{colors.text-secondary}"
        typography: "{typography.body-sm}"
        rounded: "{rounded.md}"
        height: 44px
    sidebar-item-current:
        backgroundColor: "{colors.surface}"
        textColor: "{colors.on-surface}"
        typography: "{typography.body-sm}"
        rounded: "{rounded.md}"
        height: 44px
    button-primary:
        backgroundColor: "{colors.primary}"
        textColor: "{colors.on-primary}"
        typography: "{typography.label}"
        rounded: "{rounded.sm}"
        height: "{spacing.control}"
        padding: 24px
    button-quiet:
        backgroundColor: "{colors.surface}"
        textColor: "{colors.on-surface}"
        typography: "{typography.label}"
        rounded: "{rounded.sm}"
        height: "{spacing.control}"
        padding: 24px
    panel:
        backgroundColor: "{colors.surface}"
        textColor: "{colors.on-surface}"
        rounded: "{rounded.md}"
        padding: "{spacing.u4}"
    panel-figure:
        backgroundColor: "{colors.surface-inverse}"
        textColor: "{colors.on-surface-inverse}"
        typography: "{typography.figure}"
        rounded: "{rounded.md}"
        padding: "{spacing.u4}"
    stat-label:
        textColor: "{colors.text-secondary}"
        typography: "{typography.body-sm}"
    chip:
        backgroundColor: "{colors.surface}"
        textColor: "{colors.on-surface}"
        typography: "{typography.caption}"
        rounded: "{rounded.sm}"
        padding: 8px
    input:
        backgroundColor: "{colors.surface}"
        textColor: "{colors.on-surface}"
        typography: "{typography.body-md}"
        rounded: "{rounded.md}"
        height: "{spacing.control}"
        padding: "{spacing.u3}"
    meter-track:
        backgroundColor: "{colors.track}"
        rounded: "{rounded.sm}"
        height: 8px
    meter-fill:
        backgroundColor: "{colors.link}"
        rounded: "{rounded.sm}"
        height: 8px
    divider:
        backgroundColor: "{colors.rule}"
        height: 1px
    input-edge:
        backgroundColor: "{colors.edge}"
        height: 1px
    stat-label-inverse:
        textColor: "{colors.text-on-inverse-secondary}"
        backgroundColor: "{colors.surface-inverse}"
        typography: "{typography.body-sm}"
    notice-error:
        backgroundColor: "{colors.surface}"
        textColor: "{colors.error}"
        typography: "{typography.body-sm}"
    status-pill:
        backgroundColor: "{colors.tint}"
        textColor: "{colors.on-surface}"
        typography: "{typography.caption}"
        rounded: "{rounded.md}"
    sun-core:
        backgroundColor: "{colors.garnet-75}"
    sun-inner:
        backgroundColor: "{colors.garnet-50}"
    sun-middle:
        backgroundColor: "{colors.garnet-25}"
    sun-edge:
        backgroundColor: "{colors.garnet-0}"
    band-dark:
        backgroundColor: "{colors.garnet-100}"
        textColor: "{colors.on-surface-inverse}"
        typography: "{typography.body-md}"
---

# Lanthari

## Overview

Lanthari checks a website against German rules (consent banner, imprint and privacy, accessibility, shop obligations, search and technical basics), keeps the history, and tells the owner what changed since the last run. It is sold to agencies and freelancers who look after many customer sites, and to site owners who want to be told before a customer or a competitor does.

The design reads like a **calm editorial report**, not a security dashboard. Pages sit on pale paper (`neutral`). Content sits on white sheets with hairline borders. One black block carries the figure that matters most (this week's new observations), and one red button carries the action. Headings are set in a serif (Zen Old Mincho) and everything you work with is set in Inter. Japanese restraint is the reference: space, one strong colour, almost no ornament.

The product makes **observations**, not verdicts. There is no score, no grade, no traffic light. A finding is described by a word and a shape, and it always names its basis (the rule it comes from). A run that could not reach part of a site says so with a dashed outline and the words "teilweise geprüft", and is never shown as clean.

The interface is in German first (formal register is not used; the reader is addressed as "du"), with English to follow. It is light only.

Source of truth for tokens in code: this file. `pnpm design:export` writes `src/styles/design-tokens.css` (a Tailwind v4 `@theme` block) from the front matter; `src/styles/globals.css` maps those tokens to the shadcn semantic variables. Components live in `src/components/ui` (shadcn on Base UI, edited to these tokens) and `src/components/app`. `globals.css` also imports `shadcn/tailwind.css`, which the component files need for their `data-open`, `data-closed` and `data-active` variants.

## Colors

One hue, Garnet, from blush to near-black, with ink for text. The five stops (`garnet-0` #FBE6E8, `garnet-25` #E8939C, `garnet-50` #B8283F, `garnet-75` #7A1027, `garnet-100` #330511) are tokens of their own; the roles below point at them. (The spec's `secondary` role is left unused so that shadcn's `secondary` can stay a neutral button tone.)

- **Garnet 50 (#B8283F, `primary`):** the brand and the single primary action per view. It also draws the lantern. It is **never** a severity or a status colour. Text on it is always white (6.15:1). Don't use it for text on white below 24px; use `link` instead.
- **Garnet 75 (#7A1027, `link`):** links, the current-page marker, usage meters, focus accents, and the agency band. White on it is 10.9:1, and it is 10.9:1 on white.
- **Garnet 100 (#330511, `surface-inverse`):** the one dark figure block per page, the announcement bar and the dark bands. White text on it is 17.9:1; its secondary text is `text-on-inverse-secondary` (#E8C2C6). A primary button on it keeps its white label (6.15:1), but its edge against the block is only 2.9:1, so the label carries it.
- **Ink (#13181E, `on-surface`):** body text, headings and severity marks.
- **Blush paper (#FDF5F6, `neutral`):** the page background, Garnet 0 thinned with white.
- **White (#FFFFFF, `surface`):** sheets, tables, menus and inputs.
- **Secondary text (#66696D, `text-secondary`):** meta lines, labels, table heads, captions (5.6:1 on white, 4.6:1 on `tint`).
- **Rules (#F0D9DC, `rule`):** 1px lines between rows, cells and sheets. **Edge (#7D8083, `edge`):** the border of an input, which needs 3:1 against its surroundings. **Track (#E7E8E8)** and **tint (Garnet 0, #FBE6E8)**: meter background, the current navigation item and quiet panels.
- **Error (#B3001B):** field errors and destructive confirmations only. Next to Garnet it no longer differs by colour (1.16:1 against `primary`), so an error never relies on colour: it always carries its icon and its words, and it is announced (`role="alert"`).
- **The pixel sun** on the public pages steps through the stops from the edge in: blush, `garnet-0`, `garnet-25`, `garnet-50`, and `garnet-75` at the core.

Severity has no colour. It is carried by a shape and a word in ink: ▲ hoch, ◆ mittel, ○ niedrig, ▪ pausiert, three dots for "wartet".

## Typography

Two families. **Zen Old Mincho** (500) for headings and for the large figures; **Inter** (400 and 600) for everything else. Both are self-hosted (Fontsource), so the service never makes a request to a font CDN. A German compliance checker must not fail its own check.

- **Display (40px, line height 1.15):** the page title. Fluid between 32px and 40px.
- **Headline (28px):** empty states and section openers.
- **Figure (36px, tabular):** counts in the stat strip; the black block uses 48px.
- **Title (16px, 600):** panel headings, in Inter so they read as UI, not as editorial.
- **Body (16px / 15px):** 16px for running text and inputs (never below 16px in a form control), 15px for lists, tables and secondary text.
- **Label (13px, 600, uppercase, +0.04em):** button text and table heads. Source text stays sentence case; the uppercase comes from CSS.
- **Mono (14px):** website addresses. Numbers that line up use tabular figures.

## Layout

A **left sidebar** (280px) on the paper, on screens from 768px (Tailwind `md`): the organization switcher at the top, the navigation in two labelled groups (Arbeitsbereich, Organisation), and at the bottom the Lanthari mark with the language switch, then the account. A button beside the organization folds the sidebar to a rail of icons and back; the rail keeps that button, the marks and tooltips with the names. On narrower screens the sidebar is an off-canvas sheet opened from a slim top bar.

The work sits on **one white sheet**, inset into the paper with a 1px rule and an 8px radius (on phones it fills the screen). From 1280px (Tailwind `xl`, 80rem) a third pane, the **activity column** (256px), sits on the paper to the right of the sheet, like the sidebar on the left, with no edge of its own: the sheet's edge separates them. It is open unless the person closed it, remembered per browser. Below 1280px it is a sheet from the right. The add-site setup has none. Each page opens with a **header bar** across the sheet: the title and one line of context on the left, the page's one action and the "Aktivität" button on the right, a rule under it. The content below keeps a padded column; its inner width decides the layout (container queries), not the window: a two-column table in a narrow column becomes a stack of cards.

- Spacing follows a 4px scale (4, 8, 16, 24, 32, 48, 64), named `u1` to `u7`. The steps are deliberately not called `sm`, `md`, `lg`: Tailwind resolves `max-w-md` and `max-w-sm` from the spacing namespace first, so those names would turn width utilities into 16px and 8px. The gap inside a group is smaller than the gap between groups.
- A page starts with its title and one primary action, then the thing that needs attention, then the counts, then history.
- Touch targets are 44px (navigation) to 48px (buttons and inputs).
- Tables never scroll sideways: they drop a column or turn into cards.

## Elevation & Depth

Flat. Hierarchy comes from the paper-and-sheet step (sidebar on paper, work on the white sheet), from 1px rules, and from the one dark figure block. The only shadow in the product is on menus and popovers, a soft 24px blur at about 40% ink, because they sit above the page. The sheet and the panels on it have a border, never a shadow.

## Shapes

Small, quiet corners: 2px on buttons, chips and meters, 4px on panels, inputs and menus, 6px on larger cards. Nothing is pill-shaped except avatars, which are round. The lantern and the hanko seal are the only illustrated shapes.

## Motion & Micro-interaction

Colour and background changes take 150ms (`ease`). A pressed button scales to 0.97 in 120ms with `cubic-bezier(0.23, 1, 0.32, 1)` (not under reduced motion). These are not front-matter tokens: the format has no motion group yet. Menus and sheets use the component library's own enter and exit. Animate `transform` and `opacity` only; never `transition: all`. Focus rings appear at once. Nothing loops.

## Voice & Content Strategy

- **Tone:** direct, calm, specific. Name what was observed and where, then the basis. No hype, no exclamation marks, no warnings in capital letters.
- **Wording:** "Beobachtung", never "Fehler" or "Verstoß". "teilweise geprüft" when a run was incomplete. "Beobachtung, keine Rechtsberatung" stays on every report.
- **Actions:** name the outcome ("Seite hinzufügen", "Domain bestätigen"), never "Absenden".
- **Numbers and dates:** German formats (`29.11.2026, 05:50 Uhr`, `212 von 300`), a non-breaking space before "Uhr".
- **Invented data** (sample organizations, counts, times) is marked once per page in one plain sentence, not on each element.

## Components

shadcn/ui on Base UI, restyled through tokens and variants, never through one-off classes on a single instance.

- **Sidebar** (shadcn `Sidebar`, `inset` variant, collapsible to icons): on the paper, no border of its own; the sheet's edge separates it. Items carry a 16px line icon and the name; the current item is a white pill with a 1px rule ring. Group labels are the uppercase table-head style. Counts are plain muted numbers. The organization row shows a square with the first letter, the name and the plan; its menu marks the active organization with a check.
- **Button:** `default` is the Garnet primary (one per view, white uppercase label, 48px high); `outline` is the quiet button; `ghost` for menu rows. 2px radius.
- **Page header** (`PageHead`): the bar across the top of the sheet; serif title (28px), one muted line, the page's primary action. An empty list puts its action in the empty state instead, so a view never shows two.
- **Activity panel** (`activity-panel.tsx`): a plain list on the paper, newest first. Each entry is who (bold, left out for what the system did), one line of what happened, then the website and a relative time ("vor 5 Minuten", the full date as a tooltip) in the muted caption; the entry links to where it happened. Its content follows the page: a site's entries on a site page, a run's counts (new, no longer found, not checked) in a white box above its entries on a run page, the organisation's feed elsewhere. The "Aktivität" button is a quiet outline button with the count of entries others made since it was last open, in an ink pill.
- **Not found:** a missing website or check keeps the frame: the header names what is missing, one paragraph says why that can happen, one quiet button leads back to the websites.
- **Panel** (shadcn `Card`): white, 1px rule border, 4px radius. A panel that opens a page's list carries a 2px ink top border.
- **Figure block:** the one dark (`surface-inverse`) panel with a large serif number and a muted label.
- **Stat strip:** five cells in one hairline row; the first is the figure block. A figure above zero is a link, with an arrow, to the list of websites it counts (`/sites?state=…`); both go by `matchesFilter` (`src/lib/site-filter.ts`), so they never disagree.
- **Report figures:** the severity counts of a report are its filter (`ReportView`): press one to see only its findings. While one is on, a line that stays in view says so and offers all of them again, and a link to something the filter hides turns it off. A printout always has every finding.
- **Taking back a status:** a row that leaves a list because its status was set leaves a line in its place, with what it is now and "Rückgängig" (`UndoList`). The focus goes to that button and, once undone, back to the row. No toast: the way back is where the row was, and it does not run out.
- **Sites list** (the overview's lower half, `SitesOverview`): one list, not an attention list plus a table. A row is the site's name and address, its state as a chip (partial run, pause, missing proof; none for an active site), its counts with the new badge, a line on why it needs a person or when it was last checked, and one way in. What needs a person leads. With clients the list is cut by client (a client's name, its site count, a link to its observations), the clients with something to do first; without clients the two blocks are "Braucht Aufmerksamkeit" and "In Ordnung". Every site that needs attention is listed; the rest fill up to twelve sites.
- **Settings** (`SettingsHead`, `src/components/app/settings-tabs.tsx`): the organisation's pages (Abrechnung, Bericht, Benachrichtigungen, Empfehlen, Programme) are one sidebar entry, "Einstellungen", and tabs under the page header; a tab only some roles may use is left out for the others. The person's own account stays in the account menu.
- **Observations list** (`FindingList`): one entry per finding (a rule), with the number of websites and their clients, one status for all of them, and the websites with their own controls underneath on request; a finding on a single website stays a plain row. "Einzeln" lists every observation by itself.
- **Table** (shadcn `Table`): hairline rows, uppercase heads (the head style lives in `table.tsx`), severity counts as shape plus number, a status chip. In a narrow column each row becomes a card.
- **Chip** (shadcn `Badge`): 2px radius, 1px edge. A partial run has a dashed ink edge; "neu" has a solid ink edge. A site's status in a table is a softer pill: 4px radius, the `tint` fill for every status, no edge. The word (and for "pausiert" its shape) tells the statuses apart, never the colour.
- **Meter:** an 8px track with a `link` fill; the figures are written out ("212 von 300") and the bar is decoration.
- **Menus** (shadcn `DropdownMenu`): white, 4px radius, the one shadow in the product.
- **Inputs** (shadcn `Input`): 48px high, 4px radius, `edge` border, labelled above, never placeholder-only.
- **Dropdowns** (shadcn `Select`, fed by `<option>` children through `OptionSelect`): the trigger is an input's twin, 48px high (`size="sm"`, 40px, inside a row beside a button), the list a white menu with a check on the chosen entry. An empty value travels as a stand-in, because Base UI reads "" as no choice.

Focus is visible everywhere: a 2px ink outline with 2px offset (white on the black block). Rows inside a menu show focus as the `tint` background instead, which is Base UI's menu behaviour and reads as clearly.

## Do's and Don'ts

- Do use `primary` for one action per view. Don't use it for severity, status, links, decoration or text; links have `link`.
- Do describe severity by shape and word. Don't add a score, a grade, a percentage or a traffic light.
- Do name the basis of every finding. Don't state a legal conclusion; this is observation, not advice.
- Do show an incomplete run as "teilweise geprüft" with a dashed outline. Don't present it as clean.
- Do keep sheets flat with a hairline. Don't add card shadows, gradients or glass.
- Do keep body text 16px or larger in form controls. Don't shrink text to fit a column; change the layout instead.
- Do host fonts and assets ourselves. Don't load anything from a third-party CDN.
- Do keep the interface in German first. Don't concatenate strings or hand-roll plurals, so translation stays mechanical.
- Don't add a dark mode until one is planned.

## The Look

Every screen wears one look, scoped to the class `.lanthari-theme` in `src/styles/lanthari-theme.css`: the start page, the blog, the legal pages, the sample report, the rule changes, the free check (`/check`), the shared report (`/shared/<token>`), the invitation page, the sign-in pages (`/auth/*`), and the signed-in frames (the team's app, the client area under `/client`, and the platform admin). The front matter above (garnet, serif display face, rounded corners) describes only what sits outside every frame: the theme redefines those tokens, so a frame puts the class on its root and everything under it follows, popups included.

The signed-in app has its own frame (`AppShell`, `src/components/app/app-shell.tsx`): a navigation rail on the canvas (the product's mark, the organisation switcher, the navigation with a vermilion marker on the current page, the account and the language switch), the page as one white sheet separated by hairlines, and the activity feed as a second white sheet on the right. The feed is a third column only where it helps (the overview and the pages of one site or run, below 80rem a sheet from the Activity button). The overview opens with its figures in a window on the colour field, like the product windows of the start page.

- A grey canvas (`#f4f4f4`) with flat white sheets stacked on it, 12px apart. A sheet is separated from the next by the canvas, and its own parts by 1px hairlines.
- Square corners everywhere: the scope sets every `--radius-*` to 0, so the `rounded-*` utilities and the shadcn components follow.
- `primary` is black, so the one action per view is a black button. Button labels are in the mono face, upper case, with one bevelled corner.
- Headlines use Inter, not the serif. Where a headline has two lines, the second is grey (`text-dim`).
- Tick marks in feature lists are vermilion (`text-tick`). The warm colours of the page (candle yellow, persimmon, vermilion: `--field-*` in `lanthari-theme.css`) live in the colour fields and the logo's flame and in nothing else.
- A product window sits on a colour field: a dithered mesh gradient drawn by a WebGL shader (`Photo` and `DitherField`, `src/components/landing/page-sheet.tsx` and `dither-field.tsx`), with its own number and size of blobs per tone (`default`, `top`, `mist`). It runs only near the screen and holds still under reduced motion. The window itself is flat, with one soft shadow.
- Severity keeps its shape and word as everywhere else.
- The screens before the app (the sign-in pages under `/auth/*`, and the gates of the app: signed out, no organisation, none chosen) sit in `Gate` (`src/components/app/gate.tsx`): the header bar, the colour field with the mark on the left, a white sheet on the right, and the legal links on the canvas below. A page that asks for one thing outside the app (accept an invitation, read a shared report) sits in `FocusFrame` (`src/components/landing/focus-frame.tsx`): the same canvas and header bar, with one narrow white sheet and the legal links. The `@lunora/auth-ui` card is not forked: inside the scope it drops its own border, padding and radius (`src/styles/auth.css`), and its buttons take the bevelled shape.
- The 404 page (`NotFoundPage`, `src/components/app/not-found-page.tsx`) is the one dark screen: the whole page, header and footer included, is a room (`.lights-out` in `lanthari-theme.css`) in which only the spirit's eyes show and follow the pointer. "Licht machen" lights its flame and a dithered glow; every way on is there without the light. Under reduced motion the eyes and the glow hold still.
- A report that carries an agency's own branding leaves the product's name out of the frame (`unbranded`).
- Mail (`src/mail`, drawn by React for every mail the service sends): the same look, built for mail clients. The grey canvas, one flat white sheet with a hairline, square corners, the name in the sans at the top left, a heading in Inter, one black button with a mono upper-case label (flat: a client cannot draw the bevel) and the address written out below it, hairlines between rows, a quiet panel with a 2px ink top edge for what must not be missed, and the one dark figure block for the most serious count. Severity is a shape and a word in ink (▲ hoch, ◆ mittel, ○ niedrig), never a colour. Inline styles on tables, the families every client has, no image, no remote font, no dark mode. A mail for an agency's client carries the agency's name and nothing of the product's. `tests/unit/mail-design.test.ts` ties the colours to `lanthari-theme.css`. The unsubscribe page (`lunora/lib/unsubscribe.ts`) wears the same look.

Change the scope's values in `lanthari-theme.css`, not the front matter. A new public route goes inside `PublicFrame` (`src/components/landing/public-frame.tsx`) so it gets the scope, the header and the footer; a page with a single task goes inside `FocusFrame`.
