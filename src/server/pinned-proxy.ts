import type { LookupAddress } from "node:dns";
import type { LookupFunction, Server, Socket } from "node:net";
import { connect as netConnect, createServer, isIP } from "node:net";

import { isAllowedHostname, isPublicIp } from "@/lib/public-url/url";
import type { Resolver } from "@/lib/site-check/fetch.server";
import { createGuardedLookup, isBlockedError } from "@/lib/site-check/fetch.server";

/**
 * The pinning proxy: a SOCKS5 server on this machine's loopback that the engine's own browsers are launched behind (`ENGINE_PINNED_PROXY`, `capture/pinning.ts`). The browser hands it the
 * host name and port it wants (it does no lookup of its own for a proxied name, measured), and this is the one place that resolves it and connects: the address that is judged is the address
 * that is connected to, and there is no second lookup left for a host's DNS server to answer differently. Names go through `createGuardedLookup`, the lookup the engine's HTTP fetcher
 * connects with, so a name that has any address that is not public is refused whole; a literal address, which arrives as a "name" too (and which Node never looks up), is judged here
 * with `isPublicIp`, the same judgement. Private, loopback, link-local, metadata, mapped, NAT64, documentation and every other range `isPublicIp` refuses are therefore refused
 * for every protocol that goes over TCP: pages, subresources, redirects of frames from other sites, anything a worker would open, preconnect.
 *
 * What it speaks: SOCKS5, no authentication, CONNECT only, with the domain, IPv4 and IPv6 address types. BIND, UDP ASSOCIATE and every other command are answered "command not
 * supported". A port of 0 is refused.
 *
 * Bounds: a handshake that is not complete in `handshakeTimeoutMs` is dropped (a fixed timer, not an idle one, so a client that sends a byte at a time is dropped too); at most 519 bytes (the
 * largest legal greeting, 257, and request, 262) are read before the request is parsed; the lookup and every connect attempt share one `connectTimeoutMs`, and a connect attempt ends when its client
 * goes; at most `maxConnections` clients are open at once, handshakes and tunnels together, and one past it is closed at once. One proxy serves one browser (`createPinnedProxyPool` starts one for each
 * browser that is launched), so that cap bounds that browser alone and a page that opens connections without end cannot take the places of another check's browser. A client that was answered with
 * a refusal or a failure is closed after at most `lingerMs`, whether or not it ever sends its own FIN. The client is paused while the target is dialled, and a tunnel is two `pipe`s, which keep to
 * the slower side's pace, so nothing is buffered beyond a socket's own window; a tunnel with no traffic for `idleTimeoutMs` is closed, and either side closing closes the other.
 *
 * Lookups (`createPinnedLookup`, shared by every proxy of a pool): at most `maxConcurrent` run at once and a bounded queue waits, because a page can ask for any number of host names (a `preconnect`
 * hint reaches the proxy without passing the request guard's cache and its limit of hosts) and Node's lookup threads are shared by everything the engine does; the same name asked while it is being
 * looked up shares the lookup; an answer is kept for a few seconds (`positiveMs`, never more than 30 s; refusals and failures `negativeMs`), keyed by the name, and what is kept is the judged
 * address list: the dial uses only an address that was judged. A lookup that outlives the connect timer keeps its place until it ends, because its thread is busy, and `stats().lookups` shows it.
 *
 * Privacy: it keeps nothing and logs nothing itself. A refusal is handed to `onRefused` with the host and port the browser asked for and a fixed reason, before the browser is answered, so the step
 * that loaded the page can end `blocked` (the browser alone cannot tell a refusal from a site that is down: both are `ERR_SOCKS_CONNECTION_FAILED`).
 */

/** Why an address was refused; the only text a refusal carries besides the host and the port. */
type RefusalReason = "address-not-public" | "invalid-host" | "name-not-public" | "port-zero";

interface ProxyRefusal {
    host: string;
    port: number;
    reason: RefusalReason;
}

/** What a lookup of a name came to. The addresses are the judged ones, in the order the dial tries them. */
type LookupResult = { addresses: string[] } | { failure: true } | { refusal: true };

interface PinnedLookupStats {
    /** Lookups that are running or waiting for a place now. */
    active: number;
    /** Names kept in the cache. */
    cached: number;
    /** Lookups that waited for a place, or failed for want of one. */
    queued: number;
}

interface PinnedLookup {
    /** The judged addresses of a name, or why not. Never rejects. */
    lookup: (host: string) => Promise<LookupResult>;
    stats: () => PinnedLookupStats;
}

interface PinnedLookupOptions {
    /** How long a judged-public answer is kept; at most `MAX_POSITIVE_MS`. */
    positiveMs?: number | undefined;
    /** How long a refusal or a failed lookup is kept. */
    negativeMs?: number | undefined;
    /** The most lookups running at once (`MAX_LOOKUPS`). */
    maxConcurrent?: number | undefined;
    /** The most lookups waiting for a place (`MAX_LOOKUP_QUEUE`); one past it fails at once. */
    maxQueued?: number | undefined;
    now?: (() => number) | undefined;
    /** The DNS resolver, for `createGuardedLookup`. Defaults to the system's. */
    resolve?: Resolver | undefined;
}

/** Opens a connection to one checked address. The seam tests replace, as `Transport` is for the fetcher: it is only ever given an address that passed the judgement, never a name. */
type Dial = (address: string, port: number) => Socket;

interface PinnedProxyOptions {
    /** How long one connect attempt may take before the next address is tried (`ATTEMPT_TIMEOUT_MS`). */
    attemptTimeoutMs?: number | undefined;
    /** How long the lookup and the connect may take together (`CONNECT_TIMEOUT_MS`). */
    connectTimeoutMs?: number | undefined;
    /** Opens the connection to a checked address. Defaults to `net.connect`. */
    dial?: Dial | undefined;
    /** How long a client has to send its greeting and its request (`HANDSHAKE_TIMEOUT_MS`). */
    handshakeTimeoutMs?: number | undefined;
    /** How long a tunnel may carry nothing before it is closed (`IDLE_TIMEOUT_MS`). */
    idleTimeoutMs?: number | undefined;
    /** How long a client that was answered with a refusal or a failure may stay open (`LINGER_MS`). */
    lingerMs?: number | undefined;
    /** The lookup to use; one shared by several proxies keeps one limit and one cache for all of them. Defaults to a lookup of its own made from `resolve`. */
    lookup?: PinnedLookup | undefined;
    /** The most clients open at once (`MAX_CONNECTIONS`). */
    maxConnections?: number | undefined;
    /** Called with each refused address before the browser is answered. */
    onRefused?: ((refusal: ProxyRefusal) => void) | undefined;
    /** The DNS resolver, for the lookup this proxy makes when none is passed. Defaults to the system's. */
    resolve?: Resolver | undefined;
}

interface PinnedProxyStats {
    /** Clients dropped because the connection limit was reached. */
    dropped: number;
    /** Connections made to a checked address. */
    established: number;
    /** Clients open now (handshakes and tunnels). */
    open: number;
    /** The most clients that were open at once. */
    peak: number;
    /** Addresses refused, by reason. */
    refused: Record<RefusalReason, number>;
}

interface PinnedProxy {
    /** The port on 127.0.0.1. */
    port: number;
    stats: () => PinnedProxyStats;
    /** Stops listening and closes every connection, tunnels included. Safe to call again. */
    stop: () => Promise<void>;
}

const HANDSHAKE_TIMEOUT_MS = 5000;
const CONNECT_TIMEOUT_MS = 10_000;
const ATTEMPT_TIMEOUT_MS = 4000;
/** The most addresses one connect tries: all of them were judged public, so trying the next after a failure widens nothing. */
const MAX_ATTEMPTS = 4;
/** Longer than a check lasts and than a browser keeps a pooled socket it still means to use; a tunnel that carries nothing for this long is a leak. */
const IDLE_TIMEOUT_MS = 300_000;
/**
 * One proxy serves one browser. A browser keeps at most 256 sockets in all in its pool (a constant of Chromium's socket pool as documented, not read out of the build the container installs),
 * and the connections still in their handshake count; 384 is half as much again. Measured here: a page that asks for 300 different hosts at once (`pinned-proxy.browser.test.ts`) had a peak of
 * 213 open at the proxy, and an earlier limit of 128 dropped 22 of them, so the derivation from "32 sockets to a proxy" that was first assumed was wrong for distinct hosts.
 */
const MAX_CONNECTIONS = 384;
/** How long a client that was answered with a refusal or a failure may stay open to read the answer; a client that never closes its side is closed then. */
const LINGER_MS = 2000;
/** The most name lookups running at once: Node's lookup threads (four by default) are shared by everything the engine does. */
const MAX_LOOKUPS = 4;
const MAX_LOOKUP_QUEUE = 64;
/** A judged-public answer is kept for this long at the most, whatever is asked for: the longer it is kept the longer a name that changed its answer is still dialled at the old public address. */
const MAX_POSITIVE_MS = 30_000;
const POSITIVE_MS = 10_000;
const NEGATIVE_MS = 5000;
const MAX_CACHED_NAMES = 512;
/** The largest legal greeting (version, count, 255 methods: 257 bytes) and the largest legal request (version, command, reserved, address type, a length byte, 255 bytes of name, port: 262 bytes) together: 519. */
const MAX_HANDSHAKE_BYTES = 257 + 262;

const VERSION = 5;
const NO_AUTH = 0;
const COMMAND_CONNECT = 1;
const ADDRESS_IPV4 = 1;
const ADDRESS_NAME = 3;
const ADDRESS_IPV6 = 4;

/** SOCKS5 reply codes. */
const REPLY = {
    addressTypeNotSupported: 8,
    commandNotSupported: 7,
    connectionRefused: 5,
    failure: 1,
    hostUnreachable: 4,
    notAllowed: 2,
    succeeded: 0,
    ttlExpired: 6,
} as const;

/** What a host name may look like by the time it is looked up: letters, digits, dots, hyphens and underscores (the browser sends the ASCII form of an international name). */
const HOST_NAME = /^[\w.-]+$/u;
const BRACKETS = /^\[|\]$/g;
const TRAILING_DOT = /\.$/;

const noop = (): void => undefined;

const reply = (code: number): Buffer => Buffer.from([VERSION, code, 0, ADDRESS_IPV4, 0, 0, 0, 0, 0, 0]);

/** The host as the browser asked for it, in the form the judgement and the refusal event use: lower case, no brackets, no trailing dot. */
const normalised = (host: string): string => host.toLowerCase().replaceAll(BRACKETS, "").replace(TRAILING_DOT, "");

interface ConnectRequest {
    host: string;
    port: number;
    /** What came after the request in the same chunk (a client that does not wait for the answer). */
    rest: Buffer;
}

type Parsed = { code: number } | { request: ConnectRequest } | undefined;

/** Reads the request from the start of `buffer`: undefined while it is incomplete, a reply code when it cannot be served. */
const parseRequest = (buffer: Buffer): Parsed => {
    if (buffer.length < 4) {
        return undefined;
    }

    if (buffer[0] !== VERSION) {
        return { code: REPLY.failure };
    }

    if (buffer[1] !== COMMAND_CONNECT) {
        return { code: REPLY.commandNotSupported };
    }

    const type = buffer[3];
    let length: number;

    if (type === ADDRESS_IPV4) {
        length = 4 + 4 + 2;
    } else if (type === ADDRESS_IPV6) {
        length = 4 + 16 + 2;
    } else if (type === ADDRESS_NAME) {
        if (buffer.length < 5) {
            return undefined;
        }

        length = 4 + 1 + (buffer[4] ?? 0) + 2;
    } else {
        return { code: REPLY.addressTypeNotSupported };
    }

    if (buffer.length < length) {
        return undefined;
    }

    let host: string;

    if (type === ADDRESS_IPV4) {
        host = [...buffer.subarray(4, 8)].join(".");
    } else if (type === ADDRESS_IPV6) {
        host = Array.from({ length: 8 }, (_unused, index) => buffer.readUInt16BE(4 + index * 2).toString(16)).join(":");
    } else {
        host = buffer.toString("latin1", 5, 5 + (buffer[4] ?? 0));
    }

    return { request: { host, port: buffer.readUInt16BE(length - 2), rest: buffer.subarray(length) } };
};

/** Alternates the two families so that a host whose first family does not work is not tried four times in it, and drops what repeats. */
const interleaved = (addresses: readonly string[]): string[] => {
    const unique = [...new Set(addresses)];
    const v4 = unique.filter((address) => isIP(address) === 4);
    const v6 = unique.filter((address) => isIP(address) === 6);
    const out: string[] = [];

    for (let index = 0; out.length < MAX_ATTEMPTS && (index < v4.length || index < v6.length); index += 1) {
        for (const address of [v4[index], v6[index]]) {
            if (address !== undefined && out.length < MAX_ATTEMPTS) {
                out.push(address);
            }
        }
    }

    return out;
};

type Decision = { addresses: string[] } | { failure: number } | { refusal: RefusalReason };

const asList = (answer: string | LookupAddress[]): LookupAddress[] => (typeof answer === "string" ? [{ address: answer, family: isIP(answer) }] : answer);

const lookupAll = async (lookup: LookupFunction, host: string): Promise<LookupAddress[]> =>
    new Promise((resolve, reject) => {
        lookup(host, { all: true, family: 0 }, (error, answer) => {
            if (error === null) {
                resolve(asList(answer));
            } else {
                reject(error);
            }
        });
    });

/**
 * The lookup the proxies use: the engine's guarded lookup behind a limit on how many run at once, a bounded queue, a share of a name that is being looked up, and a cache of a few seconds.
 * What it keeps is the judged address list of a name (or that it was refused, or that the lookup failed), never an address of the page's choosing.
 */
const createPinnedLookup = (options: PinnedLookupOptions = {}): PinnedLookup => {
    const { maxConcurrent = MAX_LOOKUPS, maxQueued = MAX_LOOKUP_QUEUE, negativeMs = NEGATIVE_MS, now = Date.now, positiveMs = POSITIVE_MS, resolve } = options;
    const guarded = createGuardedLookup(resolve);
    const cache = new Map<string, { result: LookupResult; until: number }>();
    const running = new Map<string, Promise<LookupResult>>();
    const waiting: (() => void)[] = [];
    let active = 0;
    let queued = 0;

    /** A place to look up in, or false when the queue is full. A place that is freed goes to the next waiting lookup without being given back. */
    const take = async (): Promise<boolean> => {
        if (active < maxConcurrent) {
            active += 1;

            return true;
        }

        if (waiting.length >= maxQueued) {
            queued += 1;

            return false;
        }

        queued += 1;
        await new Promise<void>((resume) => {
            waiting.push(resume);
        });

        return true;
    };

    const give = (): void => {
        const next = waiting.shift();

        if (next === undefined) {
            active -= 1;
        } else {
            next();
        }
    };

    const look = async (host: string): Promise<LookupResult> => {
        if (!(await take())) {
            return { failure: true };
        }

        try {
            const answered = await lookupAll(guarded, host);

            return { addresses: interleaved(answered.map((entry) => entry.address)) };
        } catch (error) {
            // `createGuardedLookup` refuses a name with no address, or any address that is not public, with its own error; anything else is a lookup that failed.
            return isBlockedError(error) ? { refusal: true } : { failure: true };
        } finally {
            give();
        }
    };

    const keep = (host: string, result: LookupResult): void => {
        const ttl = "addresses" in result ? Math.min(positiveMs, MAX_POSITIVE_MS) : negativeMs;

        if (ttl <= 0) {
            return;
        }

        if (cache.size >= MAX_CACHED_NAMES && !cache.has(host)) {
            const oldest = cache.keys().next();

            if (oldest.done !== true) {
                cache.delete(oldest.value);
            }
        }

        cache.set(host, { result, until: now() + ttl });
    };

    return {
        lookup: async (host) => {
            const kept = cache.get(host);

            if (kept !== undefined && kept.until > now()) {
                return kept.result;
            }

            let pending = running.get(host);

            if (pending === undefined) {
                pending = look(host)
                    .then((result) => {
                        keep(host, result);

                        return result;
                    })
                    .finally(() => {
                        running.delete(host);
                    });
                running.set(host, pending);
            }

            return pending;
        },
        stats: () => {
            return { active: active + waiting.length, cached: cache.size, queued };
        },
    };
};

/**
 * What the proxy may connect to for this host: the addresses that were judged, or why not. A literal address is judged as it is, a name only after the lookup that is also the connect's: it has
 * to look like a name a browser would send and be one `isAllowedHostname` lets through (no `localhost`, no `.internal`), and every address it resolves to has to be public.
 */
const decide = async (host: string, port: number, lookup: PinnedLookup, settle: <T>(work: Promise<T>) => Promise<T>): Promise<Decision> => {
    if (port === 0) {
        return { refusal: "port-zero" };
    }

    if (isIP(host) !== 0) {
        return isPublicIp(host) ? { addresses: [host] } : { refusal: "address-not-public" };
    }

    if (host === "" || host.length > 253 || !HOST_NAME.test(host)) {
        return { refusal: "invalid-host" };
    }

    if (!isAllowedHostname(host)) {
        return { refusal: "name-not-public" };
    }

    try {
        const result = await settle(lookup.lookup(host));

        if ("addresses" in result) {
            return result.addresses.length === 0 ? { failure: REPLY.hostUnreachable } : { addresses: result.addresses };
        }

        return "refusal" in result ? { refusal: "address-not-public" } : { failure: REPLY.hostUnreachable };
    } catch {
        // The connect timer ran out before the lookup did; the lookup keeps its place until it ends.
        return { failure: REPLY.hostUnreachable };
    }
};

const defaultDial: Dial = (address, port) => netConnect({ autoSelectFamily: false, family: isIP(address), host: address, noDelay: true, port });

/** Starts the proxy on 127.0.0.1 at a port the system picks. Rejects when it cannot listen. */
const startPinnedProxy = async (options: PinnedProxyOptions = {}): Promise<PinnedProxy> => {
    const {
        attemptTimeoutMs = ATTEMPT_TIMEOUT_MS,
        connectTimeoutMs = CONNECT_TIMEOUT_MS,
        dial = defaultDial,
        handshakeTimeoutMs = HANDSHAKE_TIMEOUT_MS,
        idleTimeoutMs = IDLE_TIMEOUT_MS,
        lingerMs = LINGER_MS,
        maxConnections = MAX_CONNECTIONS,
        onRefused,
        resolve,
    } = options;
    const lookup = options.lookup ?? createPinnedLookup({ resolve });
    const sockets = new Set<Socket>();
    const stats: PinnedProxyStats = {
        dropped: 0,
        established: 0,
        open: 0,
        peak: 0,
        refused: { "address-not-public": 0, "invalid-host": 0, "name-not-public": 0, "port-zero": 0 },
    };
    let clients = 0;
    let isStopped = false;
    let stopping: Promise<void> | undefined;

    const track = (socket: Socket): void => {
        sockets.add(socket);
        socket.on("error", noop);
        socket.once("close", () => {
            sockets.delete(socket);
        });
    };

    /** Opens connections to the judged addresses in turn, within what is left of `deadline`, and gives up when `client` goes: no dial of a departed client outlives it. */
    const connectTo = async (addresses: readonly string[], port: number, deadline: number, client: Socket): Promise<{ code: number } | { socket: Socket }> => {
        let code: number = REPLY.hostUnreachable;

        for (const address of addresses) {
            const left = Math.min(attemptTimeoutMs, deadline - Date.now());

            if (left <= 0) {
                return { code: REPLY.ttlExpired };
            }

            if (client.destroyed || isStopped) {
                return { code: REPLY.failure };
            }

            // eslint-disable-next-line no-await-in-loop -- one address after the other: the next is tried only when this one did not connect
            const attempt = await new Promise<{ code: number } | { socket: Socket }>((done) => {
                let socket: Socket;

                try {
                    socket = dial(address, port);
                } catch {
                    done({ code: REPLY.failure });

                    return;
                }

                track(socket);

                const finish = (result: { code: number } | { socket: Socket }): void => {
                    clearTimeout(timer);
                    client.removeListener("close", onGone);
                    done(result);
                };
                const onGone = (): void => {
                    socket.destroy();
                    finish({ code: REPLY.failure });
                };
                const timer = setTimeout(() => {
                    socket.destroy();
                    finish({ code: REPLY.ttlExpired });
                }, left);

                client.once("close", onGone);
                socket.once("connect", () => {
                    finish({ socket });
                });
                socket.once("error", (error: NodeJS.ErrnoException) => {
                    socket.destroy();
                    finish({ code: error.code === "ECONNREFUSED" ? REPLY.connectionRefused : REPLY.hostUnreachable });
                });
            });

            if ("socket" in attempt) {
                return attempt;
            }

            ({ code } = attempt);
        }

        return { code };
    };

    const serve = (client: Socket): void => {
        track(client);
        client.setNoDelay(true);

        let buffer: Buffer = Buffer.alloc(0);
        let stage: "answered" | "dialling" | "greeting" | "request" = "greeting";
        let isGone = false;
        const handshakeTimer = setTimeout(() => {
            client.destroy();
        }, handshakeTimeoutMs);

        client.once("close", () => {
            isGone = true;
            clearTimeout(handshakeTimer);
        });

        /** Answers with a refusal or a failure and closes: the client is read from again so its own close is noticed, and one that never closes is closed after `lingerMs`. */
        const answer = (message: Buffer): void => {
            stage = "answered";
            clearTimeout(handshakeTimer);
            client.end(message);
            client.resume();

            const timer = setTimeout(() => {
                client.destroy();
            }, lingerMs);

            client.once("close", () => {
                clearTimeout(timer);
            });
        };

        const refuse = (refusal: ProxyRefusal): void => {
            stats.refused[refusal.reason] += 1;

            try {
                onRefused?.(refusal);
            } catch {
                // What a listener does never changes the answer.
            }

            answer(reply(REPLY.notAllowed));
        };

        const open = async (request: ConnectRequest): Promise<void> => {
            const host = normalised(request.host);
            const deadline = Date.now() + connectTimeoutMs;
            let timer: ReturnType<typeof setTimeout> | undefined;
            // One time for the lookup and the connects together: whichever has not finished when it is up is a failure.
            const settle = async <T>(work: Promise<T>): Promise<T> =>
                Promise.race([
                    work,
                    new Promise<never>((_resolve, reject) => {
                        timer = setTimeout(() => {
                            reject(new Error("timeout"));
                        }, connectTimeoutMs);
                    }),
                ]);

            let decision: Decision;

            try {
                decision = await decide(host, request.port, lookup, settle);
            } finally {
                clearTimeout(timer);
            }

            if (isGone) {
                return;
            }

            if ("refusal" in decision) {
                refuse({ host, port: request.port, reason: decision.refusal });

                return;
            }

            if ("failure" in decision) {
                answer(reply(decision.failure));

                return;
            }

            const connected = await connectTo(decision.addresses, request.port, deadline, client);

            if ("code" in connected) {
                if (!isGone) {
                    answer(reply(connected.code));
                }

                return;
            }

            if (isGone) {
                connected.socket.destroy();

                return;
            }

            const upstream = connected.socket;

            stats.established += 1;
            upstream.once("close", () => {
                client.destroy();
            });
            client.once("close", () => {
                upstream.destroy();
            });
            client.setTimeout(idleTimeoutMs, () => {
                client.destroy();
            });
            upstream.setTimeout(idleTimeoutMs, () => {
                upstream.destroy();
            });
            client.write(reply(REPLY.succeeded));

            if (request.rest.length > 0) {
                upstream.write(request.rest);
            }

            client.pipe(upstream);
            upstream.pipe(client);
            client.resume();
        };

        const onData = (chunk: Buffer): void => {
            if (stage === "answered") {
                return;
            }

            buffer = Buffer.concat([buffer, chunk]);

            // Nothing legal is longer: a client that sends more before it is answered is not a browser.
            if (buffer.length > MAX_HANDSHAKE_BYTES) {
                client.destroy();

                return;
            }

            if (stage === "greeting") {
                if (buffer.length < 2) {
                    return;
                }

                const methods = buffer[1] ?? 0;

                if (buffer.length < 2 + methods) {
                    return;
                }

                if (buffer[0] !== VERSION || !buffer.subarray(2, 2 + methods).includes(NO_AUTH)) {
                    answer(Buffer.from([VERSION, 0xff]));

                    return;
                }

                client.write(Buffer.from([VERSION, NO_AUTH]));
                buffer = buffer.subarray(2 + methods);
                stage = "request";
            }

            if (stage === "request") {
                const parsed = parseRequest(buffer);

                if (parsed === undefined) {
                    return;
                }

                if ("code" in parsed) {
                    answer(reply(parsed.code));

                    return;
                }

                stage = "dialling";
                clearTimeout(handshakeTimer);
                client.removeListener("data", onData);
                client.pause();
                void open(parsed.request).catch(() => {
                    client.destroy();
                });
            }
        };

        client.on("data", onData);
    };

    const server: Server = createServer({ allowHalfOpen: false }, (client) => {
        clients += 1;
        stats.peak = Math.max(stats.peak, clients);
        client.once("close", () => {
            clients -= 1;
        });
        serve(client);
    });

    server.maxConnections = maxConnections;
    server.on("drop", () => {
        stats.dropped += 1;
    });
    server.on("error", noop);

    const port = await new Promise<number>((resolvePort, rejectPort) => {
        server.once("error", rejectPort);
        server.listen(0, "127.0.0.1", () => {
            server.removeListener("error", rejectPort);

            const address = server.address();

            if (address === null || typeof address === "string") {
                rejectPort(new Error("the pinning proxy has no port"));

                return;
            }

            resolvePort(address.port);
        });
    });

    return {
        port,
        stats: () => {
            return { ...stats, open: clients, refused: { ...stats.refused } };
        },
        stop: async () => {
            if (stopping === undefined) {
                isStopped = true;
                stopping = new Promise<void>((done) => {
                    server.close(() => {
                        done();
                    });
                    for (const socket of sockets) {
                        socket.destroy();
                    }
                });
            }

            return stopping;
        },
    };
};

/** A proxy for one browser, handed out by the pool: `release` stops it (and closes what is still open through it). */
interface PinnedProxyLease {
    port: number;
    release: () => Promise<void>;
}

interface PinnedProxyPoolOptions extends Omit<PinnedProxyOptions, "lookup" | "onRefused" | "resolve"> {
    /** The limits of the lookup every proxy of the pool shares. */
    lookup?: Omit<PinnedLookupOptions, "resolve"> | undefined;
    /** The most proxies, which is the most browsers, alive at once (`MAX_PROXIES`); a browser past it is not launched. */
    maxProxies?: number | undefined;
    /** Called with each refused address, and the port of the proxy that refused it, before the browser is answered. */
    onRefused?: ((refusal: ProxyRefusal & { proxyPort: number }) => void) | undefined;
    resolve?: Resolver | undefined;
}

interface PinnedProxyPoolStats {
    /** Clients dropped at a proxy's connection limit, over every proxy that has run. */
    dropped: number;
    lookups: PinnedLookupStats;
    /** The most clients any one proxy had open at once. */
    peak: number;
    /** Proxies alive now. */
    proxies: number;
    /** Addresses refused, by reason, over every proxy that has run. */
    refused: Record<RefusalReason, number>;
}

interface PinnedProxyPool {
    /** Starts a proxy of its own for one browser. Rejects when the pool is stopped or has `maxProxies` alive. */
    acquire: () => Promise<PinnedProxyLease>;
    /** The ports of the proxies alive now. */
    ports: () => number[];
    stats: () => PinnedProxyPoolStats;
    /** Stops every proxy, and refuses new ones. */
    stop: () => Promise<void>;
}

/** The most browsers alive at once. The engine does not limit how many checks run at once, each with up to three browsers; past this a browser is not launched and its step is not tested. */
const MAX_PROXIES = 16;

/**
 * A proxy for each browser that is launched, over one shared lookup. One proxy for all browsers would give a page that opens connections without end the connection places of every other check's browser;
 * a proxy of its own bounds each browser by itself, and tells which browser a refusal belongs to. Stopped with the browser (`release`), or with the pool.
 */
const createPinnedProxyPool = (options: PinnedProxyPoolOptions = {}): PinnedProxyPool => {
    const { lookup: lookupOptions, maxProxies = MAX_PROXIES, onRefused, resolve, ...proxyOptions } = options;
    const shared = createPinnedLookup({ ...lookupOptions, resolve });
    const live = new Set<PinnedProxy>();
    const totals: { dropped: number; peak: number; refused: Record<RefusalReason, number> } = {
        dropped: 0,
        peak: 0,
        refused: { "address-not-public": 0, "invalid-host": 0, "name-not-public": 0, "port-zero": 0 },
    };
    let starting = 0;
    let isStopped = false;

    const retire = async (proxy: PinnedProxy): Promise<void> => {
        if (!live.delete(proxy)) {
            return;
        }

        const { dropped, peak, refused } = proxy.stats();

        totals.dropped += dropped;
        totals.peak = Math.max(totals.peak, peak);

        for (const reason of Object.keys(refused) as RefusalReason[]) {
            totals.refused[reason] += refused[reason];
        }

        await proxy.stop();
    };

    return {
        acquire: async () => {
            if (isStopped || live.size + starting >= maxProxies) {
                throw new Error("no pinning proxy for another browser");
            }

            starting += 1;

            let port = 0;
            let proxy: PinnedProxy;

            try {
                proxy = await startPinnedProxy({
                    ...proxyOptions,
                    lookup: shared,
                    onRefused: (refusal) => {
                        onRefused?.({ ...refusal, proxyPort: port });
                    },
                });
            } finally {
                starting -= 1;
            }

            port = proxy.port;

            if (isStopped) {
                await proxy.stop();

                throw new Error("no pinning proxy for another browser");
            }

            live.add(proxy);

            return {
                port,
                release: async () => retire(proxy),
            };
        },
        ports: () => [...live].map((proxy) => proxy.port),
        stats: () => {
            const refused = { ...totals.refused };
            let { dropped, peak } = totals;

            for (const proxy of live) {
                const current = proxy.stats();

                dropped += current.dropped;
                peak = Math.max(peak, current.peak);

                for (const reason of Object.keys(current.refused) as RefusalReason[]) {
                    refused[reason] += current.refused[reason];
                }
            }

            return { dropped, lookups: shared.stats(), peak, proxies: live.size, refused };
        },
        stop: async () => {
            isStopped = true;
            await Promise.all([...live].map(async (proxy) => retire(proxy)));
        },
    };
};

export type {
    Dial,
    LookupResult,
    PinnedLookup,
    PinnedLookupOptions,
    PinnedLookupStats,
    PinnedProxy,
    PinnedProxyLease,
    PinnedProxyOptions,
    PinnedProxyPool,
    PinnedProxyPoolOptions,
    PinnedProxyPoolStats,
    PinnedProxyStats,
    ProxyRefusal,
    RefusalReason,
};
export { createPinnedLookup, createPinnedProxyPool, startPinnedProxy };
