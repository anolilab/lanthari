/**
 * The agency's logo, as the report shows it. Pure, so the server (which accepts it) and the browser (which refuses to render
 * anything else) read the same rules.
 *
 * The logo is stored as a data URL the server builds itself from the checked bytes: never the client's string, never its
 * declared type. It is only ever rendered as the `src` of an `<img>`, where an SVG's scripts do not run.
 */

/** The decoded size cap. */
export const MAX_LOGO_BYTES = 64 * 1024;
/** The cap on the base64 text a client may send for it (4 characters per 3 bytes, plus padding). */
export const MAX_LOGO_BASE64 = Math.ceil((MAX_LOGO_BYTES * 4) / 3) + 4;
export const MAX_REPORT_NAME = 80;

export type LogoType = "image/jpeg" | "image/png" | "image/svg+xml" | "image/webp";

/** What `<img src>` may be given: the data URL shape the server writes, nothing else. */
const LOGO_SRC = /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/;

export const isLogoSrc = (value: unknown): value is string => typeof value === "string" && value.length <= MAX_LOGO_BASE64 + 40 && LOGO_SRC.test(value);

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0): boolean => signature.every((byte, index) => bytes[offset + index] === byte);

/** The type the bytes really are, from their first bytes; `undefined` for anything else (an SVG is checked as text). */
const rasterType = (bytes: Uint8Array): Exclude<LogoType, "image/svg+xml"> | undefined => {
    if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
        return "image/png";
    }

    if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
        return "image/jpeg";
    }

    // RIFF....WEBP
    if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
        return "image/webp";
    }

    return undefined;
};

/** An SVG that can run code or pull in another document: a script, an event handler, a `javascript:` link, a foreign object, an external reference. */
const UNSAFE_SVG = /<\s*script|\son[a-z]+\s*=|javascript:|<\s*foreignObject|<\s*iframe|<\s*embed|<\s*object|<!ENTITY|<!DOCTYPE[^>]*\[|(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/)/i;

const svgOf = (bytes: Uint8Array): string | undefined => {
    let text: string;

    try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        return undefined;
    }

    // The root element must be `<svg`, after an optional BOM, XML declaration, comments and a DOCTYPE without an internal subset
    // (the `[` form can declare entities and is refused with the other unsafe markup).
    const body = text.replace(/^﻿/, "").replace(/^(?:\s|<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*>)*/i, "");

    return /^<svg[\s>]/i.test(body) ? text : undefined;
};

export type LogoResult = { dataUrl: string; ok: true; type: LogoType } | { ok: false; problem: "empty" | "not_an_image" | "too_large" | "unsafe_svg" };

const decode = (base64: string): Uint8Array | undefined => {
    try {
        return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    } catch {
        return undefined;
    }
};

/**
 * Checks the bytes a client sent as base64 and builds the data URL to store. The size, the real type (magic bytes; an SVG
 * is read as text) and, for an SVG, the second guard against scripts are checked here, whatever the client claims.
 */
export const readLogo = (base64: string): LogoResult => {
    const clean = base64.replaceAll(/\s/g, "");

    if (clean === "") {
        return { ok: false, problem: "empty" };
    }

    if (clean.length > MAX_LOGO_BASE64) {
        return { ok: false, problem: "too_large" };
    }

    const bytes = decode(clean);

    if (bytes === undefined || bytes.length === 0) {
        return { ok: false, problem: "not_an_image" };
    }

    if (bytes.length > MAX_LOGO_BYTES) {
        return { ok: false, problem: "too_large" };
    }

    const raster = rasterType(bytes);

    if (raster !== undefined) {
        // `clean` decoded, so it holds only the base64 alphabet: it is what the data URL carries.
        return { dataUrl: `data:${raster};base64,${clean}`, ok: true, type: raster };
    }

    const svg = svgOf(bytes);

    if (svg === undefined) {
        return { ok: false, problem: "not_an_image" };
    }

    if (UNSAFE_SVG.test(svg)) {
        return { ok: false, problem: "unsafe_svg" };
    }

    return { dataUrl: `data:image/svg+xml;base64,${clean}`, ok: true, type: "image/svg+xml" };
};

/** The name a report carries: one line, trimmed, at most {@link MAX_REPORT_NAME} characters; `undefined` when it is too long. */
export const cleanReportName = (value: string): string | undefined => {
    const name = value.trim().replaceAll(/\s+/g, " ");

    return name.length > MAX_REPORT_NAME ? undefined : name;
};

/** The agency's identity on a report: what the plan's white label puts in the header. */
export interface Branding {
    logo: string | null;
    name: string | null;
}
