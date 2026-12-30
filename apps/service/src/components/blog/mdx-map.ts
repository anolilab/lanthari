import { Anchor, Blockquote, CheckCta, Cta, H2, H3, InlineCode, OrderedList, Paragraph, Pre, Rule, Table, Td, Th, UnorderedList } from "./mdx-components";
import { PaidPlansNote } from "~/components/paid-plans-note";

/** What an article's markup turns into: the elements of the blog's look, the `<Cta>` block and `<PaidPlansNote />`, which goes right behind a sentence that names a paid plan. Kept apart from the components so their file only exports components. */
export const blogMdxComponents = {
    a: Anchor,
    blockquote: Blockquote,
    code: InlineCode,
    Cta,
    h2: H2,
    h3: H3,
    hr: Rule,
    ol: OrderedList,
    p: Paragraph,
    PaidPlansNote,
    pre: Pre,
    table: Table,
    td: Td,
    th: Th,
    ul: UnorderedList,
};

/** The same, with the comparison pages' call to action: the free check's form beside the statement. */
export const comparisonMdxComponents = { ...blogMdxComponents, Cta: CheckCta };
