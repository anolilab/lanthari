import { SERVICE_NAME } from "~/brand";
import { NOINDEX } from "~/lib/seo";

/** The head of a legal page: its own name as the German heading says it, and a description when it has one. Legal pages stay out of search results; their links still count. */
export const legalHead = (title: string, description?: string): { meta: Array<Record<string, string>> } => ({
    meta: [{ title: `${title} | ${SERVICE_NAME}` }, ...(description === undefined ? [] : [{ content: description, name: "description" }]), NOINDEX],
});
