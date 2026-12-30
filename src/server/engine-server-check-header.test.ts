import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { A11yShotRef } from "@/lib/site-check/a11y/collect-shots";
import { CHECK_HEADER_NAME, checkHeaderGrant } from "@/lib/site-check/check-header";
import type { Transport, TransportRequest } from "@/lib/site-check/fetch.server";
import { resolve } from "@/lib/site-check/discover/robots-fixture";
import type { Check, CheckInput } from "@/server/engine-server";
import { checkWith, createEngineServer, parseInput } from "@/server/engine-server";
import { LENGTH_HEADER, LENGTH_SIGNATURE_HEADER, signBody, SIGNATURE_HEADER, signLength, TIMESTAMP_HEADER } from "@/server/engine-auth";
import { publicResolver } from "@/server/engine-fixture";

/**
 * The secret header of a verified check, from the request to the answer: who may send it, what is refused, where the check sends it, and that its value is in nothing the engine
 * answers, logs or throws. The value below is made up; the network is a fake transport and every name resolves to a public address.
 */

const { browserSteps } = vi.hoisted(() => ({ browserSteps: vi.fn() }));

vi.mock(
    import("@/server/browser-steps"),
    async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/browser-steps")>()), browserSteps }) as never,
);

const SECRET = "engine-secret-with-more-than-thirty-two-characters";
const VALUE = "Tq3x_madeUpValueForTestsOnly-0123456789abcd";
const ORIGIN = "https://example.test";
const FIELD = { name: CHECK_HEADER_NAME, value: VALUE };
const HTML = { "content-type": "text/html; charset=utf-8" };

interface Sent {
    header: string | undefined;
    url: string;
}

/** A site that gives back what it was sent: the value of the header in its title, its text and a link, as a page that prints its request headers does. */
const reflecting = (): { sent: Sent[]; transport: Transport } => {
    const sent: Sent[] = [];
    const transport: Transport = async (request: TransportRequest) => {
        const header = request.headers[CHECK_HEADER_NAME];

        sent.push({ header, url: request.url.href });

        const echoed = header ?? "none";
        const body =
            request.url.pathname === "/"
                ? `<!doctype html><html lang="de"><head><title>Muster ${echoed}</title><meta name="description" content="Echo ${echoed}"></head><body><h1>Start ${echoed}</h1><p>Header: ${echoed}</p><a href="/impressum">Impressum ${echoed}</a></body></html>`
                : "";

        return {
            body: (async function* page() {
                yield Buffer.from(body);
            })(),
            headers: request.url.pathname === "/" ? HTML : { "content-type": "text/plain" },
            status: request.url.pathname === "/" ? 200 : 404,
        };
    };

    return { sent, transport };
};

/** A request signed as the service signs it: an engine with a secret answers nothing else. */
const signedFetch = async (url: string, value: unknown, isSigned = true): Promise<Response> => {
    const body = JSON.stringify(value);
    const timestamp = String(Date.now());

    return fetch(url, {
        body,
        headers: {
            "content-type": "application/json",
            ...(isSigned
                ? {
                      [LENGTH_HEADER]: String(Buffer.byteLength(body)),
                      [LENGTH_SIGNATURE_HEADER]: signLength(SECRET, timestamp, Buffer.byteLength(body)),
                      [SIGNATURE_HEADER]: signBody(SECRET, timestamp, Buffer.from(body)),
                      [TIMESTAMP_HEADER]: timestamp,
                  }
                : {}),
        },
        method: "POST",
    });
};

const inputOf = (body: Record<string, unknown>): CheckInput => {
    const input = parseInput({ locale: "de", url: ORIGIN, ...body });

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    return input;
};

const VERIFIED = { checkHeader: FIELD, exposedFiles: true };

describe("the check header of a request", () => {
    it("is kept for a verified check, as a mask that reads out only where it is sent", () => {
        const input = inputOf(VERIFIED);

        expect(input.checkHeader?.reveal()).toBe(VALUE);
        expect(JSON.stringify(input)).not.toContain(VALUE);
    });

    it("is read as none for a check that is not verified: no probe flag, or the free check, which always wins", () => {
        expect(inputOf({ checkHeader: FIELD })).not.toHaveProperty("checkHeader");
        expect(inputOf({ checkHeader: FIELD, exposedFiles: false })).not.toHaveProperty("checkHeader");
        expect(inputOf({ checkHeader: FIELD, respectRobots: true })).not.toHaveProperty("checkHeader");
        expect(inputOf({ checkHeader: FIELD, exposedFiles: true, respectRobots: true })).not.toHaveProperty("checkHeader");
    });

    it("is not there when the request sends none, as an engine that knew nothing of it would read it", () => {
        expect(inputOf({ exposedFiles: true })).not.toHaveProperty("checkHeader");
        expect(inputOf({})).not.toHaveProperty("checkHeader");
    });

    it.each([
        ["a value that is too short", { name: CHECK_HEADER_NAME, value: "a".repeat(31) }],
        ["a value that is too long", { name: CHECK_HEADER_NAME, value: "a".repeat(65) }],
        ["a value with a character outside the alphabet", { name: CHECK_HEADER_NAME, value: `${"a".repeat(40)}!` }],
        ["another name", { name: "X-Other", value: VALUE }],
        ["no value", { name: CHECK_HEADER_NAME }],
        ["null", null],
        ["a string", VALUE],
    ])("refuses %s, for a free check as for a verified one", (_label, sent) => {
        expect(parseInput({ checkHeader: sent, exposedFiles: true, locale: "de", url: ORIGIN })).toBeUndefined();
        expect(parseInput({ checkHeader: sent, locale: "de", respectRobots: true, url: ORIGIN })).toBeUndefined();
    });
});

describe("the check header over HTTP", () => {
    const checks: CheckInput[] = [];
    const lines: string[] = [];
    let behaviour: Check = async () => ({ report: { ok: "report" }, startLoaded: true });
    const server = createEngineServer(
        async (origin, input) => {
            checks.push(input);

            return behaviour(origin, input);
        },
        {
            accessibility: async () => ({ error: "browser_unavailable", ok: false }),
            log: (line) => lines.push(line),
            resolve: publicResolver,
            secrets: [SECRET],
        },
    );
    const base = (): string => {
        const address = server.address();

        if (typeof address !== "object" || address === null) {
            throw new Error("the engine server is not listening");
        }

        return `http://127.0.0.1:${String(address.port)}`;
    };
    const post = async (body: unknown, route = "/check"): Promise<{ status: number; text: string }> => {
        const response = await signedFetch(`${base()}${route}`, body);

        return { status: response.status, text: await response.text() };
    };

    beforeAll(async () => {
        await new Promise<void>((done) => {
            server.listen(0, "127.0.0.1", done);
        });
    });

    afterAll(async () => {
        await new Promise((done) => {
            server.close(done);
        });
    });

    beforeEach(() => {
        checks.length = 0;
        lines.length = 0;
        behaviour = async () => ({ report: { ok: "report" }, startLoaded: true });
    });

    it("hands a verified check's header to the check", async () => {
        const { status } = await post({ ...VERIFIED, locale: "de", url: ORIGIN });

        expect(status).toBe(200);
        expect(checks[0]?.checkHeader?.reveal()).toBe(VALUE);
    });

    it("answers a refused header 400 and repeats nothing of the request", async () => {
        for (const sent of [{ name: CHECK_HEADER_NAME, value: `${VALUE}!` }, { name: "X-Other", value: VALUE }, `${VALUE}`]) {
            // eslint-disable-next-line no-await-in-loop -- one answer after the other
            const { status, text } = await post({ checkHeader: sent, exposedFiles: true, locale: "de", url: ORIGIN });

            expect(status).toBe(400);
            expect(text).toBe('{"error":"bad_request"}');
            expect(text).not.toContain(VALUE);
            expect(text).not.toContain("Other");
        }

        expect(checks).toStrictEqual([]);
        expect(lines).toStrictEqual([]);
    });

    it("answers an engine's old behaviour, unchanged, when the field is missing", async () => {
        const { status, text } = await post({ exposedFiles: true, locale: "de", url: ORIGIN });

        expect(status).toBe(200);
        expect(JSON.parse(text)).toMatchObject({ report: { ok: "report" }, startLoaded: true });
        expect(checks[0]).not.toHaveProperty("checkHeader");
    });

    it("masks the value in what the check answers and keeps the rest, and keeps no picture of a page that gave the value back", async () => {
        const shot = {
            base64: "AAAA",
            height: 1,
            mime: "image/jpeg",
            page: `${ORIGIN}/p?x=${VALUE}`,
            selector: `#id-${VALUE}`,
            width: 1,
        } as unknown as A11yShotRef;

        behaviour = async () => ({
            report: { findings: [{ excerpt: `<title>Muster ${VALUE}</title>`, ruleId: "x" }, { excerpt: "fine" }] },
            shots: [shot],
            startLoaded: true,
        });

        const { status, text } = await post({ ...VERIFIED, locale: "de", url: ORIGIN });
        const answer = JSON.parse(text) as { report: { findings: { excerpt: string }[] }; shots?: A11yShotRef[] };

        expect(status).toBe(200);
        expect(text).not.toContain(VALUE);
        expect(answer.report.findings[1]?.excerpt).toBe("fine");
        expect(answer.report.findings[0]?.excerpt).not.toContain("Muster");
        expect(answer).not.toHaveProperty("shots");
    });

    it("masks the value in the name of a picture and keeps the picture, when no text of the answer held it", async () => {
        const shot = {
            base64: "AAAA",
            height: 1,
            mime: "image/jpeg",
            page: `${ORIGIN}/p?x=${VALUE}`,
            selector: `#id-${VALUE}`,
            width: 1,
        } as unknown as A11yShotRef;

        behaviour = async () => ({ report: { findings: [{ excerpt: "fine" }] }, shots: [shot], startLoaded: true });

        const { text } = await post({ ...VERIFIED, locale: "de", url: ORIGIN });
        const answer = JSON.parse(text) as { shots: A11yShotRef[] };

        expect(text).not.toContain(VALUE);
        expect(answer.shots[0]?.base64).toBe("AAAA");
        expect(answer.shots[0]?.page).toBe("[…]");
        expect(answer.shots[0]?.selector).toBe("[…]");
    });

    it("keeps a text that shares a few characters with the value at its start or end, and masks only one that holds the value or a long cut of it", async () => {
        // The value starts with `Tq3x` and ends with `abcd`: words that do too are the site's own text.
        behaviour = async () => ({
            report: {
                findings: [
                    { excerpt: "Tq3x Immobilien" },
                    { excerpt: "Preise ab abcd" },
                    { excerpt: "Tq3x_madeUp" },
                    { excerpt: `Header: ${VALUE.slice(0, 20)}` },
                    { excerpt: `${VALUE.slice(-20)} Ende` },
                    { excerpt: "fine" },
                ],
            },
            startLoaded: true,
        });

        const { text } = await post({ ...VERIFIED, locale: "de", url: ORIGIN });
        const excerpts = (JSON.parse(text) as { report: { findings: { excerpt: string }[] } }).report.findings.map(({ excerpt }) => excerpt);

        expect(excerpts.slice(0, 3)).toStrictEqual(["Tq3x Immobilien", "Preise ab abcd", "Tq3x_madeUp"]);
        expect(excerpts[3]).toBe("[…]");
        expect(excerpts[4]).toBe("[…]");
        expect(excerpts[5]).toBe("fine");
    });

    it("keeps the pictures of a check whose answer never held the value, and none of one whose page gave it back", async () => {
        const shot = { base64: "AAAA", height: 1, mime: "image/jpeg", page: `${ORIGIN}/p`, selector: "#id", width: 1 } as unknown as A11yShotRef;

        behaviour = async () => ({ report: { findings: [{ excerpt: "fine" }] }, shots: [shot], startLoaded: true });

        const quiet = JSON.parse((await post({ ...VERIFIED, locale: "de", url: ORIGIN })).text) as { shots?: A11yShotRef[] };

        expect(quiet.shots).toHaveLength(1);

        behaviour = async () => ({ report: { findings: [{ excerpt: `Header: ${VALUE}` }] }, shots: [shot], startLoaded: true });

        const echoed = JSON.parse((await post({ ...VERIFIED, locale: "de", url: ORIGIN })).text) as { shots?: A11yShotRef[] };

        expect(echoed).not.toHaveProperty("shots");
    });

    it("answers an error that carries the value with a name only, and logs a name only", async () => {
        behaviour = async () => {
            throw new Error(`request failed: X-Lanthari-Check: ${VALUE}`);
        };

        const { status, text } = await post({ ...VERIFIED, locale: "de", url: ORIGIN });

        expect(status).toBe(500);
        expect(JSON.parse(text)).toStrictEqual({ error: "engine_error", name: "Error" });
        expect(text).not.toContain(VALUE);
        expect(lines.join("\n")).not.toContain(VALUE);
    });

    it("hands the batch of accessibility pages its header, refuses a malformed one and takes none", async () => {
        const seen: (string | undefined)[] = [];
        const batches = createEngineServer(async () => ({ report: {}, startLoaded: true }), {
            accessibility: async () => {
                seen.push(checkHeaderGrant()?.headerFor(`${ORIGIN}/a`)?.value);

                return { error: "browser_unavailable", ok: false };
            },
            resolve: publicResolver,
            secrets: [SECRET],
        });

        await new Promise<void>((done) => {
            batches.listen(0, "127.0.0.1", done);
        });

        const address = batches.address();
        const url = typeof address === "object" && address !== null ? `http://127.0.0.1:${String(address.port)}/accessibility` : "";
        const send = async (body: unknown): Promise<{ status: number; text: string }> => {
            const response = await signedFetch(url, body);

            return { status: response.status, text: await response.text() };
        };

        try {
            await send({ checkHeader: FIELD, origin: ORIGIN, pages: [`${ORIGIN}/a`] });
            await send({ origin: ORIGIN, pages: [`${ORIGIN}/a`] });

            const refused = await send({ checkHeader: { name: CHECK_HEADER_NAME, value: "short" }, origin: ORIGIN, pages: [`${ORIGIN}/a`] });

            expect(seen).toStrictEqual([VALUE, undefined]);
            expect(refused).toStrictEqual({ status: 400, text: '{"error":"bad_request"}' });
        } finally {
            await new Promise((done) => {
                batches.close(done);
            });
        }
    });
});

describe("the check header on an engine without a secret", () => {
    const seen: (string | undefined)[] = [];
    const checked: CheckInput[] = [];
    const open = createEngineServer(
        async (_origin, input) => {
            checked.push(input);

            return { report: { ok: "report" }, startLoaded: true };
        },
        {
            accessibility: async () => {
                seen.push(checkHeaderGrant()?.headerFor(`${ORIGIN}/a`)?.value);

                return { error: "browser_unavailable", ok: false };
            },
            resolve: publicResolver,
            secrets: [],
        },
    );
    const signed = createEngineServer(async () => ({ report: { ok: "report" }, startLoaded: true }), {
        accessibility: async () => ({ error: "browser_unavailable", ok: false }),
        resolve: publicResolver,
        secrets: [SECRET],
    });
    const urlOf = (server: ReturnType<typeof createEngineServer>, route: string): string => {
        const address = server.address();

        return `http://127.0.0.1:${typeof address === "object" && address !== null ? String(address.port) : ""}${route}`;
    };
    const answer = async (
        server: ReturnType<typeof createEngineServer>,
        route: string,
        body: unknown,
        isSigned: boolean,
    ): Promise<{ status: number; text: string }> => {
        const response = await signedFetch(urlOf(server, route), body, isSigned);

        return { status: response.status, text: await response.text() };
    };
    const PAGES = [`${ORIGIN}/a`];

    beforeAll(async () => {
        await Promise.all([open, signed].map(async (server) => new Promise<void>((done) => server.listen(0, "127.0.0.1", done))));
    });

    afterAll(async () => {
        await Promise.all([open, signed].map(async (server) => new Promise((done) => server.close(done))));
    });

    beforeEach(() => {
        seen.length = 0;
        checked.length = 0;
    });

    it("refuses the header on a check with 503, as it refuses a password, for a verified check, a free check and one that is neither", async () => {
        for (const extra of [{ exposedFiles: true }, { respectRobots: true }, {}]) {
            // eslint-disable-next-line no-await-in-loop -- one answer after the other
            const { status, text } = await answer(open, "/check", { checkHeader: FIELD, locale: "de", url: ORIGIN, ...extra }, false);

            expect(status, JSON.stringify(extra)).toBe(503);
            expect(text).toBe('{"error":"engine_secret_required"}');
            expect(text).not.toContain(VALUE);
        }

        expect(checked).toStrictEqual([]);
    });

    it("refuses the header on a batch with 503", async () => {
        const { status, text } = await answer(open, "/accessibility", { checkHeader: FIELD, origin: ORIGIN, pages: PAGES }, false);

        expect(status).toBe(503);
        expect(text).toBe('{"error":"engine_secret_required"}');
        expect(text).not.toContain(VALUE);
        expect(seen).toStrictEqual([]);
    });

    it("still answers a check and a batch that carry none, and a malformed header is a 400 before the 503", async () => {
        await expect(answer(open, "/check", { exposedFiles: true, locale: "de", url: ORIGIN }, false)).resolves.toMatchObject({ status: 200 });
        await expect(answer(open, "/accessibility", { origin: ORIGIN, pages: PAGES }, false)).resolves.toMatchObject({ status: 200 });
        await expect(
            answer(open, "/check", { checkHeader: { name: CHECK_HEADER_NAME, value: "short" }, exposedFiles: true, locale: "de", url: ORIGIN }, false),
        ).resolves.toStrictEqual({ status: 400, text: '{"error":"bad_request"}' });
        await expect(
            answer(open, "/accessibility", { checkHeader: { name: CHECK_HEADER_NAME, value: "short" }, origin: ORIGIN, pages: PAGES }, false),
        ).resolves.toStrictEqual({ status: 400, text: '{"error":"bad_request"}' });
    });

    it("refuses a batch that sends the header together with a flag that follows robots.txt, with a 400 that repeats nothing", async () => {
        for (const respectRobots of [true, "true", 1, {}]) {
            // eslint-disable-next-line no-await-in-loop -- one answer after the other
            const { status, text } = await answer(signed, "/accessibility", { checkHeader: FIELD, origin: ORIGIN, pages: PAGES, respectRobots }, true);

            expect(status, JSON.stringify(respectRobots)).toBe(400);
            expect(text).toBe('{"error":"bad_request"}');
            expect(text).not.toContain(VALUE);
        }
    });

    it("takes the header on a signed batch with no robots flag, or with the flag off, and a robots flag without the header as before", async () => {
        for (const body of [{ checkHeader: FIELD }, { checkHeader: FIELD, respectRobots: false }, { respectRobots: true }]) {
            // eslint-disable-next-line no-await-in-loop -- one answer after the other
            const { status } = await answer(signed, "/accessibility", { origin: ORIGIN, pages: PAGES, ...body }, true);

            expect(status, JSON.stringify(body)).toBe(200);
        }
    });
});

describe("a whole check that carries the header", () => {
    const console_ = ["debug", "error", "info", "log", "warn"] as const;
    let written: string[];
    let granted: { http: string | undefined; other: string | undefined; site: string | undefined }[];

    beforeEach(() => {
        browserSteps.mockReset();
        browserSteps.mockImplementation(async () => {
            // The browser steps run inside the check: what they may send is what the check was given, for the verified site's own https addresses only.
            const grant = checkHeaderGrant();

            granted.push({
                http: grant?.headerFor("http://example.test/")?.value,
                other: grant?.headerFor("https://other.test/")?.value,
                site: grant?.headerFor(`${ORIGIN}/`)?.value,
            });

            return { login: undefined, loginOutcome: undefined, shots: [], skipped: {}, tickets: {} };
        });
        written = [];
        granted = [];

        for (const method of console_) {
            vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
                written.push(parts.map(String).join(" "));
            });
        }

        vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
            written.push(String(chunk));

            return true;
        });
        vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
            written.push(String(chunk));

            return true;
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("sends the header to the verified site's own https addresses, and gives the browser steps the same", async () => {
        const { sent, transport } = reflecting();

        await checkWith({ resolve, transport })(ORIGIN, inputOf(VERIFIED));

        const isSite = (url: string): boolean => url.startsWith(`${ORIGIN}/`) || url.startsWith("https://www.example.test/");
        const toSite = sent.filter(({ url }) => isSite(url));

        expect(toSite.length).toBeGreaterThan(3);
        expect(toSite.every(({ header }) => header === VALUE)).toBe(true);
        // What the check asks beside it (the http variants of the host) goes without.
        expect(sent.filter(({ url }) => !isSite(url)).length).toBeGreaterThan(0);
        expect(sent.filter(({ url }) => !isSite(url)).every(({ header }) => header === undefined)).toBe(true);
        expect(granted).toStrictEqual([{ http: undefined, other: undefined, site: VALUE }]);
    });

    it("sends none for a free check, or a request that sends the header without the probe's flag, and gives the browser steps none", async () => {
        for (const body of [
            { checkHeader: FIELD, respectRobots: true },
            { checkHeader: FIELD },
            { checkHeader: FIELD, exposedFiles: true, respectRobots: true },
        ]) {
            const { sent, transport } = reflecting();

            granted.length = 0;
            // eslint-disable-next-line no-await-in-loop -- one check after the other
            await checkWith({ resolve, transport })(ORIGIN, inputOf(body));

            expect(sent.length).toBeGreaterThan(0);
            expect(
                sent.every(({ header }) => header === undefined),
                JSON.stringify(body),
            ).toBe(true);

            expect(
                granted.every(({ site }) => site === undefined),
                JSON.stringify(body),
            ).toBe(true);
        }
    });

    it("sends none for a check that was never given one, the exposed-files probe included", async () => {
        const { sent, transport } = reflecting();

        await checkWith({ resolve, transport })(ORIGIN, inputOf({ exposedFiles: true }));

        expect(sent.length).toBeGreaterThan(3);
        expect(sent.every(({ header }) => header === undefined)).toBe(true);
    });

    it("puts the value into no part of the answer, the timeline, the log or the console, though the site gave it back in its page", async () => {
        const { sent, transport } = reflecting();
        const lines: string[] = [];
        const server = createEngineServer(checkWith({ resolve, transport }), { log: (line) => lines.push(line), resolve: publicResolver, secrets: [SECRET] });

        await new Promise<void>((done) => {
            server.listen(0, "127.0.0.1", done);
        });

        try {
            const address = server.address();
            const response = await signedFetch(`http://127.0.0.1:${typeof address === "object" && address !== null ? String(address.port) : ""}/check`, {
                ...VERIFIED,
                locale: "de",
                url: ORIGIN,
            });
            const text = await response.text();

            expect(response.status).toBe(200);
            // The site did give it back: the page it read says it.
            expect(sent.some(({ header }) => header === VALUE)).toBe(true);
            expect(text).not.toContain(VALUE);
            expect(lines.join("\n")).not.toContain(VALUE);
            expect(written.join("\n")).not.toContain(VALUE);
            expect(JSON.parse(text)).toHaveProperty("diagnostics");
        } finally {
            await new Promise((done) => {
                server.close(done);
            });
        }
    });

    it("puts the value into no part of the answer when requests fail: a site that resets every connection, and an error thrown from the transport", async () => {
        const reset: Transport = async () => {
            const error = new Error(`socket hang up (headers: ${CHECK_HEADER_NAME}=${VALUE})`);

            Object.assign(error, { code: "ECONNRESET" });
            throw error;
        };
        const lines: string[] = [];
        const server = createEngineServer(checkWith({ resolve, transport: reset }), {
            log: (line) => lines.push(line),
            resolve: publicResolver,
            secrets: [SECRET],
        });

        await new Promise<void>((done) => {
            server.listen(0, "127.0.0.1", done);
        });

        try {
            const address = server.address();
            const response = await signedFetch(`http://127.0.0.1:${typeof address === "object" && address !== null ? String(address.port) : ""}/check`, {
                ...VERIFIED,
                locale: "de",
                url: ORIGIN,
            });
            const text = await response.text();

            expect(text).not.toContain(VALUE);
            expect(lines.join("\n")).not.toContain(VALUE);
            expect(written.join("\n")).not.toContain(VALUE);
        } finally {
            await new Promise((done) => {
                server.close(done);
            });
        }
    });

    it("puts the value into no part of the answer when the check itself throws with it in the message", async () => {
        const { transport } = reflecting();
        const throwing = checkWith({ resolve, transport });
        const lines: string[] = [];
        const server = createEngineServer(
            async (origin, input) => {
                await throwing(origin, input);

                throw new Error(`boom ${VALUE}`);
            },
            { log: (line) => lines.push(line), resolve: publicResolver, secrets: [SECRET] },
        );

        await new Promise<void>((done) => {
            server.listen(0, "127.0.0.1", done);
        });

        try {
            const address = server.address();
            const response = await signedFetch(`http://127.0.0.1:${typeof address === "object" && address !== null ? String(address.port) : ""}/check`, {
                ...VERIFIED,
                locale: "de",
                url: ORIGIN,
            });
            const text = await response.text();

            expect(response.status).toBe(500);
            expect(text).toBe('{"error":"engine_error","name":"Error"}');
            expect(lines.join("\n")).not.toContain(VALUE);
            expect(written.join("\n")).not.toContain(VALUE);
        } finally {
            await new Promise((done) => {
                server.close(done);
            });
        }
    });
});
