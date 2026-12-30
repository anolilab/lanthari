/**
 * Renders a mail element to its HTML. `renderToStaticMarkup` is synchronous and runs in a Worker, so a mail builder stays a plain
 * function. The doctype is written here because React does not print one for a static render.
 */
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

export const renderMail = (element: ReactElement): string => `<!doctype html>\n${renderToStaticMarkup(element)}\n`;
