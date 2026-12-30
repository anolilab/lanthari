import type { ReactNode } from "react";

import { Code } from "~/components/landing/code";
import { PAD, PageSheet, SheetHead } from "~/components/landing/page-sheet";
import { cn } from "~/lib/utils";

import type { Block, PageContent, Section } from "./agent-content";

const H2 = "font-display text-[clamp(1.5rem,1.1rem+1.4vw,2rem)] leading-[1.1] font-medium tracking-[-0.03em] text-balance";

/** Text with `code` between backticks: the backticked parts become code spans, the rest stays text. */
const Inline = ({ text }: { text: string }): ReactNode =>
    text.split("`").map((part, index) => (index % 2 === 1 ? <Code key={`${index.toString()}-${part}`}>{part}</Code> : part));

/**
 * A table that never scrolls sideways: from 720px a table, below it each row is a card whose cells carry their column's name. The heads stay in
 * the markup for a screen reader.
 */
const DataTable = ({ head, rows }: { head: readonly string[]; rows: ReadonlyArray<readonly string[]> }): ReactNode => (
    <table className="text-body-sm w-full border-y">
        <thead className="max-[719px]:sr-only">
            <tr className="border-b text-start">
                {head.map((name) => (
                    <th className="text-table-head text-muted-foreground py-2 pe-4 text-start font-semibold tracking-wide uppercase" key={name} scope="col">
                        {name}
                    </th>
                ))}
            </tr>
        </thead>
        <tbody>
            {rows.map((row) => (
                <tr className="border-b last:border-b-0 max-[719px]:grid max-[719px]:gap-1 max-[719px]:py-3" key={row.join("|")}>
                    {row.map((value, column) => (
                        <td
                            className="text-muted-foreground py-3 pe-4 align-top break-words max-[719px]:block max-[719px]:py-0 max-[719px]:before:text-caption max-[719px]:before:text-dim max-[719px]:before:block max-[719px]:before:content-[attr(data-label)]"
                            data-label={head[column] ?? ""}
                            key={`${head[column] ?? ""}-${value}`}
                        >
                            <Inline text={value} />
                        </td>
                    ))}
                </tr>
            ))}
        </tbody>
    </table>
);

const BlockView = ({ block }: { block: Block }): ReactNode => {
    switch (block.kind) {
        case "code": {
            return (
                // A scrollable region has to be reachable by keyboard. The prompt is a sentence in the page's language, so it wraps; the commands and configs keep their lines and scroll.
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                <pre className={cn("bg-tint text-body-sm overflow-x-auto p-4 font-mono", block.lang === "text" && "break-words whitespace-pre-wrap")} lang={block.lang === "json" ? "en" : undefined} tabIndex={0}>
                    <code>{block.code}</code>
                </pre>
            );
        }
        case "h3": {
            return <h3 className="font-title text-title mt-4 font-semibold">{block.text}</h3>;
        }
        case "links": {
            return (
                <ul className="divide-y border-y">
                    {block.items.map((item) => (
                        <li key={item.path}>
                            <a className="text-body-md block py-3 [@media(hover:hover)]:hover:bg-background" href={item.path}>
                                <span className="font-semibold underline-offset-[0.2em]">{item.label}</span>
                                {item.note === undefined ? undefined : (
                                    <span className="text-body-sm text-muted-foreground block">
                                        <Inline text={item.note} />
                                    </span>
                                )}
                            </a>
                        </li>
                    ))}
                </ul>
            );
        }
        case "list": {
            return (
                <ul className="text-body-sm text-muted-foreground divide-y border-y">
                    {block.items.map((item) => (
                        <li className="py-3" key={item}>
                            <Inline text={item} />
                        </li>
                    ))}
                </ul>
            );
        }
        case "p": {
            return (
                <p className="text-body-sm text-muted-foreground">
                    <Inline text={block.text} />
                </p>
            );
        }
        case "table": {
            return <DataTable head={block.head} rows={block.rows} />;
        }
    }
};

const SectionView = ({ section }: { section: Section }): ReactNode => (
    <PageSheet aria-labelledby={`${section.id}-h`} id={section.id}>
        <div className={cn(PAD, "grid gap-8 py-12 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] min-[900px]:gap-16 min-[900px]:py-14")}>
            <h2 className={H2} id={`${section.id}-h`}>
                {section.title}
            </h2>
            <div className="grid min-w-0 content-start gap-5">
                {section.blocks.map((block, index) => (
                    <BlockView block={block} key={`${block.kind}-${index.toString()}`} />
                ))}
            </div>
        </div>
    </PageSheet>
);

/** The sheets of an agent page: the head, then one sheet per section. The route puts them into the public frame. */
export const ContentPage = ({ content }: { content: PageContent }): ReactNode => (
    <>
        <PageSheet aria-labelledby="agents-h">
            <SheetHead as="h1" dim={content.dim} id="agents-h" intro={content.intro} tag={content.tag} title={content.title} />
        </PageSheet>
        {content.sections.map((section) => (
            <SectionView key={section.id} section={section} />
        ))}
    </>
);
