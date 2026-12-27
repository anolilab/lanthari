/**
 * What the browser steps know about the pinning proxy (`src/server/pinned-proxy.ts`): whether it was asked for, the one port it listens on, the flags that point the browser at
 * it, and the channel on which it tells a page that it refused an address. The proxy lives in the server and this module in the library, so the library never imports the server:
 * the server hands the port and the refusals over here.
 *
 * `ENGINE_PINNED_PROXY=1` asks for it. It then holds for the whole process: a browser is launched only through a proxy of its own, and when no proxy can be had (the pool did not start, it was
 * stopped, or it is full) or the browser is a remote one, which cannot take launch flags, there is no browser (`BrowserUnavailableError`), never one without the proxy.
 * The port is never read from the environment: only the pool that the server started in this process hands a port out, so a value left in the environment cannot point the browser at another listener.
 *
 * How it combines with the peer-address check (`ENGINE_PEER_CHECK`, `browser-session.ts`): behind the proxy the address a response came from is the proxy's own, so the check
 * is off by design while pinning is on (`isPinningAsked`), as it is behind a proxy variable. Pinning off: the check runs as configured.
 */

type Environment = Readonly<Record<string, string | undefined>>;

/** True when the owner asked for the pinning proxy (`ENGINE_PINNED_PROXY=1`). Any other value is off. */
const isPinningAsked = (env: Environment = process.env): boolean => env.ENGINE_PINNED_PROXY?.trim() === "1";

/** A proxy for one browser: its port, and `release`, which stops it when the browser is gone. */
interface PinnedProxyLease {
    port: number;
    release: () => Promise<void>;
}

let provider: (() => Promise<PinnedProxyLease>) | undefined;

/** Set by the server once the proxy pool is ready, and cleared when it stops. Nothing else calls it. */
const setPinnedProxyProvider = (next: (() => Promise<PinnedProxyLease>) | undefined): void => {
    provider = next;
};

/** A proxy for a browser about to be launched, or undefined when none can be had: the pool is not running, is stopped or is full. */
const acquirePinnedProxy = async (): Promise<PinnedProxyLease | undefined> => {
    try {
        return await provider?.();
    } catch {
        return undefined;
    }
};

const proxyOfBrowser = new WeakMap<object, number>();

/** Says that a browser was launched behind the proxy at this port, so a page of it listens for that proxy's refusals and no other's. */
const markPinnedBrowser = (browser: object, port: number): void => {
    proxyOfBrowser.set(browser, port);
};

/** The port of the proxy a browser is behind, or undefined for a browser that is not. */
const pinnedPortOf = (browser: object | null): number | undefined => (browser === null ? undefined : proxyOfBrowser.get(browser));

/**
 * The flags that make a browser reach every address through the proxy and nothing else. `--proxy-bypass-list=<-loopback>` takes loopback out of the browser's own
 * bypass list: without it a page can reach the engine's own listener, and anything else on this machine's loopback, without the proxy ever seeing the connection.
 * A SOCKS5 proxy carries TCP only, so what is UDP has to be switched off in the browser. Measured on this Chromium (`pinned-proxy.browser.test.ts`, a UDP listener on this machine):
 * `--webrtc-ip-handling-policy=disable_non_proxied_udp` is what stops WebRTC: without it a STUN request reaches the listener behind the proxy too, and `--force-webrtc-ip-handling-policy`, the
 * name one would expect, did not change that. WebTransport (HTTP/3) sends nothing behind the proxy whether or not `--disable-quic` is given: the proxy setting itself makes its handshake fail, and
 * without a proxy it does send. `--disable-quic` is kept for what the measurement cannot show, QUIC for a page load or a service that is HTTP/3 only, which a TCP proxy could not carry either.
 * The script that removes `RTCPeerConnection` and `WebTransport` (layer 5 of the guard) is a third layer that the page can undo; these flags are not.
 */
const pinnedBrowserArgs = (port: number): string[] => [
    `--proxy-server=socks5://127.0.0.1:${String(port)}`,
    "--proxy-bypass-list=<-loopback>",
    "--disable-quic",
    "--webrtc-ip-handling-policy=disable_non_proxied_udp",
];

/** An address the proxy refused to connect to: the host as the browser asked for it (lower case, an IPv6 address without brackets) and the port. Nothing else of the request. */
interface PinRefusal {
    host: string;
    port: number;
    /** The port of the proxy that refused it, which tells the browser it belongs to. */
    proxyPort: number;
}

const listeners = new Set<(refusal: PinRefusal) => void>();

/** Listens for the proxy's refusals; returns the function that stops listening. A page does this for as long as it is open. */
const onPinRefused = (listener: (refusal: PinRefusal) => void): (() => void) => {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
};

/** Called by the proxy before it answers the browser, so the refusal is known by the time the page's load fails. A listener that throws does not stop the others. */
const reportPinRefused = (refusal: PinRefusal): void => {
    for (const listener of [...listeners]) {
        try {
            listener(refusal);
        } catch {
            // One page's listener never changes what the proxy does.
        }
    }
};

/** The key a refusal and a page's request have in common: the host without brackets and trailing dot, in lower case, and the port the browser connects to. */
const pinKeyOf = (host: string, port: number): string =>
    `${host
        .toLowerCase()
        .replaceAll(/^\[|\]$/g, "")
        .replace(/\.$/, "")}:${String(port)}`;

/** `pinKeyOf` for a URL the browser requests, with the default port of its scheme. Undefined for a URL that does not parse or is not http(s). */
const pinKeyOfUrl = (rawUrl: string): string | undefined => {
    if (!URL.canParse(rawUrl)) {
        return undefined;
    }

    const url = new URL(rawUrl);

    if (url.protocol !== "http:" && url.protocol !== "https:") {
        return undefined;
    }

    return pinKeyOf(url.hostname, url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port));
};

export type { PinnedProxyLease, PinRefusal };
export {
    acquirePinnedProxy,
    isPinningAsked,
    markPinnedBrowser,
    onPinRefused,
    pinKeyOf,
    pinKeyOfUrl,
    pinnedBrowserArgs,
    pinnedPortOf,
    reportPinRefused,
    setPinnedProxyProvider,
};
