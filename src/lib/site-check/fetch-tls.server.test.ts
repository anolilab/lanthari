import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { X509Certificate } from "node:crypto";
import type { Server } from "node:https";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { certificateKeyOf, createNodeTransport, REQUEST_HEADERS } from "@/lib/site-check/fetch.server";
import { offersHybridGroup } from "@/lib/site-check/tls-client-hello";

/**
 * The TLS facts of a response, read from real handshakes with local servers that use a throwaway self-signed certificate made with the openssl command line into a
 * temporary directory (nothing of it is kept in the repository). No test here connects to anything but 127.0.0.1.
 */

const toLocal = ((_host, _options, callback) => {
    callback(null, [{ address: "127.0.0.1", family: 4 }]);
}) as Parameters<typeof createNodeTransport>[0];

interface Throwaway {
    cert: string;
    dir: string;
    key: string;
}

const opensslIsThere = (): boolean => {
    try {
        execFileSync("openssl", ["version"], { stdio: "ignore" });

        return true;
    } catch {
        return false;
    }
};

const makeCertificate = (dir: string, name: string, keyArguments: string[]): Throwaway => {
    const key = join(dir, `${name}.key`);
    const cert = join(dir, `${name}.pem`);

    execFileSync(
        "openssl",
        [
            "req",
            "-x509",
            "-newkey",
            ...keyArguments,
            "-nodes",
            "-keyout",
            key,
            "-out",
            cert,
            "-days",
            "2",
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=DNS:localhost",
        ],
        { stdio: "ignore" },
    );

    return { cert: readFileSync(cert, "utf8"), dir, key: readFileSync(key, "utf8") };
};

/** A root, an intermediate (EC key, signed by the root's RSA key) and a leaf (RSA 2048, signed by the intermediate's EC key), all throwaway. The server sends the leaf and the intermediate. */
const makeChain = (dir: string): { ca: string; cert: string; key: string } => {
    const run = (...args: string[]): void => {
        execFileSync("openssl", args, { cwd: dir, stdio: "ignore" });
    };

    writeFileSync(join(dir, "ca.cnf"), "basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n");
    writeFileSync(join(dir, "leaf.cnf"), "subjectAltName=DNS:localhost\n");
    run(
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        "root.key",
        "-out",
        "root.pem",
        "-days",
        "2",
        "-subj",
        "/CN=Test Root",
        "-addext",
        "basicConstraints=critical,CA:TRUE",
    );
    run(
        "req",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-nodes",
        "-keyout",
        "int.key",
        "-out",
        "int.csr",
        "-subj",
        "/CN=Test Intermediate",
    );
    run(
        "x509",
        "-req",
        "-in",
        "int.csr",
        "-CA",
        "root.pem",
        "-CAkey",
        "root.key",
        "-CAcreateserial",
        "-out",
        "int.pem",
        "-days",
        "2",
        "-sha256",
        "-extfile",
        "ca.cnf",
    );
    run("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "leaf.key", "-out", "leaf.csr", "-subj", "/CN=localhost");
    run(
        "x509",
        "-req",
        "-in",
        "leaf.csr",
        "-CA",
        "int.pem",
        "-CAkey",
        "int.key",
        "-CAcreateserial",
        "-out",
        "leaf.pem",
        "-days",
        "2",
        "-sha256",
        "-extfile",
        "leaf.cnf",
    );

    return {
        ca: readFileSync(join(dir, "root.pem"), "utf8"),
        cert: `${readFileSync(join(dir, "leaf.pem"), "utf8")}${readFileSync(join(dir, "int.pem"), "utf8")}`,
        key: readFileSync(join(dir, "leaf.key"), "utf8"),
    };
};

const listen = async (options: Parameters<typeof createServer>[0]): Promise<{ server: Server; url: URL }> => {
    const server = createServer(options, (_request, response) => {
        response.writeHead(200, { "Content-Type": "text/plain" }).end("hallo");
    });

    await new Promise<void>((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();

    return { server, url: new URL(`https://localhost:${String(address !== null && typeof address === "object" ? address.port : 0)}/`) };
};

const fetchOnce = async (certificate: Throwaway, options: Parameters<typeof createServer>[0]) => {
    const { server, url } = await listen({ cert: certificate.cert, key: certificate.key, ...options });

    try {
        const transport = createNodeTransport(toLocal, { ca: certificate.cert });
        const response = await transport({ headers: REQUEST_HEADERS, method: "GET", signal: AbortSignal.timeout(5000), url });

        for await (const chunk of response.body) {
            void chunk;
        }

        return response;
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => {
            server.close(resolve);
        });
    }
};

/** What this Node's default ClientHello offers, which decides what the hybrid cases can show: a library that does not offer the group cannot handshake with a server that allows only it. */
const hybridOffered = await offersHybridGroup();
/** Node 22 negotiates the hybrid group and does not name it, so the fact has no `group` there. Node 24, which the engine runs on, names it. */
const hybridGroup = Number(process.versions.node.split(".")[0]) >= 24 ? { group: "X25519MLKEM768" } : {};

describe.skipIf(!opensslIsThere())("the TLS facts of a response", () => {
    let dir = "";
    let ec: Throwaway;

    beforeAll(() => {
        dir = mkdtempSync(join(tmpdir(), "lanthari-tls-"));
        ec = makeCertificate(dir, "ec", ["ec", "-pkeyopt", "ec_paramgen_curve:prime256v1"]);
    });

    afterAll(() => {
        rmSync(dir, { force: true, recursive: true });
    });

    it.skipIf(!hybridOffered)("reads the hybrid group from a server that allows only X25519MLKEM768, which the default ClientHello offers", async () => {
        const response = await fetchOnce(ec, { ecdhCurve: "X25519MLKEM768" });

        expect(response.tls).toBe("TLSv1.3");
        expect(response.tlsFacts).toStrictEqual({ ...hybridGroup, hybridOffered: true });
    });

    it.skipIf(!hybridOffered)("reads the hybrid group from a server that has both, and the classical group when the server allows only X25519", async () => {
        const classical = await fetchOnce(ec, { ecdhCurve: "X25519" });
        const both = await fetchOnce(ec, { ecdhCurve: "X25519MLKEM768:X25519" });

        expect(classical.tlsFacts).toStrictEqual({ group: "X25519", hybridOffered: true });
        expect(both.tlsFacts).toStrictEqual({ ...hybridGroup, hybridOffered: true });
    });

    it("says the checker did not offer the hybrid group when its ClientHello did not, and reads the classical group of a server that has both", async () => {
        const both = await fetchOnce(ec, { ecdhCurve: "X25519MLKEM768:X25519" });

        expect(both.tlsFacts).toStrictEqual({ ...(hybridOffered ? hybridGroup : { group: "X25519" }), hybridOffered });
    });

    it("reads TLS 1.2 and its classical group from a server that does not take TLS 1.3", async () => {
        const response = await fetchOnce(ec, { ecdhCurve: "prime256v1", maxVersion: "TLSv1.2" });

        expect(response.tls).toBe("TLSv1.2");
        expect(response.tlsFacts).toStrictEqual({ group: "prime256v1", hybridOffered });
    });

    it("reads the key and signature of the leaf and the intermediate the server sent, and leaves out the root", async () => {
        const chain = makeChain(dir);
        const { server, url } = await listen({ cert: chain.cert, key: chain.key });

        try {
            const transport = createNodeTransport(toLocal, { ca: chain.ca });
            const response = await transport({ headers: REQUEST_HEADERS, method: "GET", signal: AbortSignal.timeout(5000), url });

            for await (const chunk of response.body) {
                void chunk;
            }

            expect(response.certificate?.chain).toStrictEqual([
                { bits: 2048, signature: "ecdsa-with-SHA256", type: "rsa" },
                { curve: "prime256v1", signature: "sha256WithRSAEncryption", type: "ec" },
            ]);
        } finally {
            server.closeAllConnections();
            await new Promise((resolve) => {
                server.close(resolve);
            });
        }
    });

    it("reads a self-signed leaf as a chain of one", async () => {
        const response = await fetchOnce(ec, {});

        expect(response.certificate?.chain).toStrictEqual([{ curve: "prime256v1", signature: "ecdsa-with-SHA256", type: "ec" }]);
    });

    it("reads a short RSA key and a SHA-1 signature from a certificate, and nothing from bytes that are no certificate", ({ skip }) => {
        let weak: Throwaway | undefined;

        try {
            weak = makeCertificate(dir, "weak", ["rsa:1024", "-sha1"]);
        } catch {
            // An OpenSSL that refuses to make such a certificate cannot run this case.
        }

        if (weak === undefined) {
            skip();

            return;
        }

        expect(certificateKeyOf(new X509Certificate(weak.cert).raw)).toStrictEqual({ bits: 1024, signature: "sha1WithRSAEncryption", type: "rsa" });
    });

    it("reads nothing from bytes that are no certificate", () => {
        expect(certificateKeyOf(Buffer.from("no certificate"))).toBeUndefined();
    });

    it("resolves with the certificate and the protocol of a server that closes the connection right after its answer, and raises no unhandled rejection", async () => {
        // The ClientHello check answers later than the response, as it does on its first call: the socket is gone by then. The test holds the answer until the server saw the socket close.
        let answerHello: (value: boolean) => void = () => {};
        const hello = new Promise<boolean>((resolve) => {
            answerHello = resolve;
        });

        vi.resetModules();
        vi.doMock("@/lib/site-check/tls-client-hello", () => ({ offersHybridGroup: async () => hello }));

        const fresh = await import("@/lib/site-check/fetch.server");
        const unhandled = vi.fn();

        process.on("unhandledRejection", unhandled);

        const { server, url } = await listen({ cert: ec.cert, key: ec.key });
        const socketClosed = new Promise<void>((resolve) => {
            server.removeAllListeners("request");
            server.on("request", (request, response) => {
                request.socket.once("close", resolve);
                response.writeHead(301, { Connection: "close", Location: "/elsewhere" }).end();
            });
        });

        try {
            const transport = fresh.createNodeTransport(toLocal, { ca: ec.cert });
            const pending = transport({ headers: fresh.REQUEST_HEADERS, method: "GET", signal: AbortSignal.timeout(5000), url });

            await socketClosed;
            answerHello(true);

            const response = await pending;

            for await (const chunk of response.body) {
                void chunk;
            }

            // A rejection nobody handled is reported once the microtasks of this turn are done.
            await new Promise((resolve) => {
                setImmediate(resolve);
            });

            expect(response.status).toBe(301);
            expect(response.tls).toBe("TLSv1.3");
            expect(response.certificate?.issuer).toBe("localhost");
            expect(response.tlsFacts?.hybridOffered).toBe(true);
            expect(unhandled).not.toHaveBeenCalled();
        } finally {
            vi.doUnmock("@/lib/site-check/tls-client-hello");
            vi.resetModules();
            process.off("unhandledRejection", unhandled);
            server.closeAllConnections();
            await new Promise((resolve) => {
                server.close(resolve);
            });
        }
    });

    it("gives no TLS facts for a plain http response", async () => {
        const { createServer: createPlain } = await import("node:http");
        const server = createPlain((_request, response) => {
            response.writeHead(200).end("hallo");
        });

        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        try {
            const address = server.address();
            const transport = createNodeTransport(toLocal);
            const response = await transport({
                headers: REQUEST_HEADERS,
                method: "GET",
                signal: AbortSignal.timeout(5000),
                url: new URL(`http://localhost:${String(address !== null && typeof address === "object" ? address.port : 0)}/`),
            });

            for await (const chunk of response.body) {
                void chunk;
            }

            expect(response.tls).toBeUndefined();
            expect(response.tlsFacts).toBeUndefined();
        } finally {
            server.closeAllConnections();
            await new Promise((resolve) => {
                server.close(resolve);
            });
        }
    });
});
