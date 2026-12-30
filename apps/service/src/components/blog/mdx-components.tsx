import { useLingui } from "@lingui/react/macro";
import type { ComponentProps, ReactNode } from "react";

import { PageLink } from "~/components/pages/page-link";
import { CheckForm } from "~/components/landing/check-form";
import { buttonVariants } from "~/components/ui/button-variants";

/**
 * The look of an article's body, in the public pages' tokens: flat, square, hairlines, no shadows. The elements below stand
 * in for the MDX output, so an article is written in plain Markdown. Spacing sits on the elements (each one starts below the
 * one before), and the wrapper in the route removes the first one's.
 */

export const H2 = (props: ComponentProps<"h2">): ReactNode => (
    <h2
        className="font-display mt-14 scroll-mt-24 text-[clamp(1.5rem,1.2rem+1vw,1.875rem)] leading-[1.15] font-medium tracking-[-0.03em] text-balance"
        {...props}
    />
);

export const H3 = (props: ComponentProps<"h3">): ReactNode => (
    <h3 className="font-title mt-9 scroll-mt-24 text-[1.1875rem] leading-snug font-semibold" {...props} />
);

export const Paragraph = (props: ComponentProps<"p">): ReactNode => <p className="text-body-md mt-5 leading-[1.75]" {...props} />;

export const UnorderedList = (props: ComponentProps<"ul">): ReactNode => (
    <ul className="text-body-md marker:text-dim mt-5 list-disc space-y-2 ps-6 leading-[1.7]" {...props} />
);

export const OrderedList = (props: ComponentProps<"ol">): ReactNode => (
    <ol className="text-body-md marker:text-dim mt-5 list-decimal space-y-2 ps-6 leading-[1.7]" {...props} />
);

export const Anchor = (props: ComponentProps<"a">): ReactNode => <a className="text-link underline underline-offset-[0.2em]" {...props} />;

export const Blockquote = (props: ComponentProps<"blockquote">): ReactNode => (
    <blockquote className="text-body-md text-muted-foreground border-foreground mt-6 border-s-2 ps-5 leading-[1.7]" {...props} />
);

export const InlineCode = (props: ComponentProps<"code">): ReactNode => <code className="bg-muted border px-1.5 py-0.5 font-mono text-[0.875em] [overflow-wrap:anywhere]" {...props} />;

// `Pre` and `Table` scroll sideways on a narrow screen, so they take focus: that is how a keyboard scrolls them.
export const Pre = (props: ComponentProps<"pre">): ReactNode => (
    <pre
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll container
        tabIndex={0}
        className="bg-muted text-body-sm mt-6 overflow-x-auto border p-4 font-mono leading-relaxed [&_code]:border-0 [&_code]:bg-transparent [&_code]:p-0"
        {...props}
    />
);

export const Rule = (): ReactNode => <hr className="my-12 border-t" />;

export const Table = (props: ComponentProps<"table">): ReactNode => {
    const { t } = useLingui();

    return (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll container
        <div aria-label={t`Tabelle`} className="mt-6 overflow-x-auto border" role="group" tabIndex={0}>
            <table className="text-body-sm w-full min-w-120 border-collapse text-start" {...props} />
        </div>
    );
};

export const Th = (props: ComponentProps<"th">): ReactNode => (
    <th className="bg-muted text-label border-b px-4 py-2.5 text-start font-semibold [&:not(:first-child)]:border-s" {...props} />
);

export const Td = (props: ComponentProps<"td">): ReactNode => <td className="border-t px-4 py-2.5 align-top [&:not(:first-child)]:border-s" {...props} />;

/** The call to action at the end of an article: one line of text and the one black button, to the check on the start page. */
export const Cta = ({ children, label }: { children: ReactNode; label: string }): ReactNode => (
    <div className="mt-14 grid justify-items-start gap-5 border-t pt-8">
        <p className="font-display max-w-xl text-[1.375rem] leading-[1.25] font-medium tracking-[-0.02em] text-balance">{children}</p>
        <PageLink className={buttonVariants()} hash="check" page="home">
            {label}
        </PageLink>
    </div>
);

/** A closing statement in two tones, like the heads of the pages: the first sentence in ink, the rest in grey. Anything but plain text stays as written. */
const twoTones = (children: ReactNode): ReactNode => {
    const [first, ...rest] = typeof children === "string" ? children.split(/(?<=[.!?])\s+/) : [];

    return first === undefined || rest.length === 0 ? (
        children
    ) : (
        <>
            {first} <span className="text-dim">{rest.join(" ")}</span>
        </>
    );
};

/** The call to action of the comparison pages: the statement and, beside it on a wide screen, the free check's own form, so the visitor starts without leaving the page. */
export const CheckCta = ({ children, label }: { children: ReactNode; label: string }): ReactNode => (
    <div className="bg-muted mt-14 grid gap-8 border p-6 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,32.5rem)] min-[900px]:items-start min-[900px]:gap-14 min-[900px]:p-10">
        <p className="font-display max-w-[26ch] text-[clamp(1.375rem,1.1rem+0.9vw,1.75rem)] leading-[1.2] font-medium tracking-[-0.025em] text-balance">
            {twoTones(children)}
        </p>
        <CheckForm className="max-w-none" embedded label={label} />
    </div>
);
