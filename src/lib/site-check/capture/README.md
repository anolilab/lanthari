# Browser capture for the consent checks

Fills `ConsentCapture` (`../snapshot.ts`): what a browser saw of one site in each of four consent states. The consent rules
read the result and never touch a browser.

The accessibility scan (`../a11y/scan-site.server.ts`) runs in a browser of its own session and uses the same guard
(`createRequestGuard`, `guardContext`, `guardHops`), so everything under "Guard" holds for it too. A page runs the whole check
as five browser steps, each in its own call: the four consent states, then the accessibility scan (`scanSiteAccessibility`,
up to 45 seconds). `runSiteChecks` (`../run.server.ts`) judges the tickets of all five. The ticket envelope shared by both kinds is `../ticket.ts`; the page runs the steps with `../browser-run.ts` and tells the server why a step gave no ticket (`../skipped.ts`).

| File                  | What it is                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------- |
| `browser-source.ts`   | `createBrowserSource()`: where the browser comes from.                                                   |
| `capture-state.ts`    | `captureState(origin, state, deps)`: one state, one fresh session, one deadline.                         |
| `capture-consent.ts`  | `captureConsent(origin, deps)`: the four states one after the other. `mergeBannerFacts` joins the facts. |
| `guard.ts`            | The public-address guard on the browser context. See "Guard".                                            |
| `collect.ts`          | The code that runs inside the page and reads it.                                                         |
| `snapshot-builder.ts` | Turns what the page and the browser reported into a `PageSnapshot`. Pure.                                |
| `request-log.ts`      | Every request with its phase, party, status and whether it was aborted.                                  |
| `plan.ts`             | Phases of a state and the mapping of banner failures to reason codes. Pure.                              |
| `colour.ts`           | Colour parsing and the WCAG contrast ratio. Pure.                                                        |
| `challenge.ts`        | Tells a bot-challenge page from the site. Pure.                                                          |
| `party.ts`            | First or third party by registrable domain. Pure.                                                        |

The cookie and storage names that consent tools set live in `../data/consent-tool-storage.ts`, with the matcher
`isConsentToolName`.

## What a caller counts against the visitor's allowance

**Four browser sessions per `captureConsent` run (a full check adds a fifth one for the accessibility scan)**, one per state (`none`, `reject`, `accept`, `gpc`), each with its own
browser connection and a fresh context, so no state sees a cookie or a storage entry another one set. A caller that runs one
state per request (`captureState`) counts one session per call. The page loads in those four sessions are about ten: `none`
and `gpc` load and reload (two each), `reject` and `accept` load, click and reload (the click may load a page too).

Each state stays inside a budget of 27 seconds (`budgetMs`), enforced with a deadline: when it runs out the browser is
closed and the state is `not-tested` with the reason `deadline`. A full run is therefore up to 108 seconds when it is called
as one piece. That does not fit one serverless call; run one state per call.

The read after a load and the read after the reload each wait 4 seconds first (`LOAD_SETTLE_MS`), so a banner that loads
its own script a few seconds late is in them; the wait after a click is 1.5 seconds.

A banner that comes later than that is found by the banner driver, which waits for it: up to 4.5 seconds, and less when the
state's time is short (a quarter of what is left, at least one second). In the `none` state the first read is then taken
again, in place of the first one, when more than 9 seconds of the state's time are left, so its buttons and switches are
read; its cookies and storage are those of the later moment. A banner later still is not recognised, and the rules that need
it report `not-tested` with `banner-not-recognised`.

Where the page loaded a script or style sheet whose address names a consent tool (`consent/tool-hint.ts`) and the driver found
no banner, it waits again, for up to two more rounds, but **a round starts only while time is left for what follows it**: more
than 9 seconds (the click, the reload, its wait and the second read) plus the driver's wait, and in `reject` and `accept` 2.5
seconds more for the click. How many rounds fit therefore depends on the state's budget and on what the launch, the page load
and the first 4-second wait used of it. At the 60 seconds of the reference suite a banner of about eleven seconds is found in
every state (`slow-tool-banner`). At the 27 seconds a state has in production (`STATE_BUDGET_MS`) one extra round fits on a
fast connection, a second one practically never does, and a slow connection or slow page loads leave none: the banner is
then not recognised. A page without such a script gets no longer wait, so a banner of that age is not recognised
(`slow-banner-no-tool`). The rules that are silent when they find nothing (`consent-pre-ticked-toggle`,
`consent-reject-label`, `consent-legal-links-covered`) report `not-tested` when the banner was recognised but was not on the
page when it was read: they count the banner's own switches and buttons, and a menu or search button elsewhere on the page
does not count as having seen the banner.

After the reload, the `reject` state looks for the banner again with the driver's wait when the banner was late on the first
load and is not on the page in the read after the reload; a recognised banner that is then visible is read in place of that
read. That costs the wait only on a site whose banner was late, and **only while more than 5.7 seconds of the state's time are
left** (the driver's 4.5 seconds, plus the reserve for the read). With less left the search is skipped, and the state is still
`captured`: its read after the reload carries `isBannerSearchSkipped`, and `consent-asked-again-after-reject` reports
`not-tested` with `banner-wait-skipped` instead of a clean result. At 27 seconds the search
runs when the launch, the two page loads, the click and the reads together took less than about 9.8 seconds for a banner of six
seconds (`very-late-banner-asks-again`), and less for a later one. The test `reference/state-budget.browser.test.ts` runs that
site at 27 seconds with a slow server. A banner later than the wait is not seen after the reload either, and the rule reports
nothing for it.

The 4-second wait after a load and a reload is cut to what the state's time allows (the time left less the 1.2-second read
reserve), and a navigation keeps back only the 1.5-second wait for itself. After a slow load or reload the read can therefore
come sooner than 4 seconds after the load, and a banner of a few seconds is missing from it. For the read after the reload of a `reject` state
that is not a clean result: a wait that the time cut short marks the read (`isBannerSearchSkipped`) **whether or not a banner is in it**, since a
banner on the page that early may be one the page closes a moment later. `consent-asked-again-after-reject` then reports `not-tested` with
`banner-wait-skipped`, never `found` and never clean (`reference/slow-reload.browser.test.ts` loads a page whose reload does not finish). The other
rules that read the load after a reload (`consent-choice-changes-nothing`, `consent-added-without-click`, the Google signals after a reject) still read a cut wait as a full one.

## States and phases

| State    | What it does                                                                           | Phases                                      |
| -------- | -------------------------------------------------------------------------------------- | ------------------------------------------- |
| `none`   | Loads the page, looks for the banner, clicks nothing, reloads.                         | `first-load`, `after-reload`                |
| `reject` | Loads, presses the banner's reject button, reloads.                                    | `first-load`, `after-click`, `after-reload` |
| `accept` | Loads, presses the banner's accept button, reloads.                                    | `first-load`, `after-click`, `after-reload` |
| `gpc`    | Sends `Sec-GPC: 1` and sets `navigator.globalPrivacyControl`, clicks nothing, reloads. | `first-load`, `after-reload`                |

One `PageSnapshot` per phase. A request belongs to the phase it was made in, and the requests of every snapshot are read when
the state is over, so a request that came while the banner was looked for is not lost. Cookies, storage and the page facts
are read when the phase's snapshot is taken. **A state is `captured` only when every one of its phases is present**; otherwise it is `not-tested`
with a reason, never a capture with a missing phase.

`captureState` returns `{ capture, banner }`: the `StateCapture` and what it found out about the banner (`isRecognised`,
`tool`, `clicks`). `mergeBannerFacts` joins the banner facts of several states into the `BannerFacts` of a `ConsentCapture`.

Reasons for `not-tested`: `browser-unavailable` (no endpoint, and no local browser in development), `blocked` (the address was
refused by the guard), `address-not-public` and `address-unverified` (the page was served from an address that is not public, or from one that could not be learned; only when `ENGINE_PEER_CHECK=enforce`), `challenge-page` (the page is a bot challenge), `banner-not-recognised` (a click state on a page whose banner the rule
library does not know, or knows but does not show), `banner-wait-skipped` (a rule's search for a late banner had no time left; it is a reason of a rule's result, not of a state), `button-missing` (the rule found the banner and could not finish),
`timeout` (the page did not load, or the click did not finish in time), `deadline` (the budget ran out), `error`.

- `none` and `gpc` are captured with or without a banner. `gpc` does not look for a banner; `bannerCoversViewport` and the
  buttons of its snapshots show what the page displayed.
- The banner is found and answered by `createBannerDriver` (`../consent/banner.ts`), made per state from the time that is left.
- `captureConsent` never throws. When one state finds no browser, the states after it are not tried.
- No user agent is set: a mismatched one gets a challenge page. The context asks for German (`locale: "de-DE"`, so the `Accept-Language` header and `navigator.language` agree), because the checks read German law. Fonts and media are not aborted: an aborted response never
  returns its `Set-Cookie` header, and the cookie would be missing from the capture.
- The scroll position changes once: to test whether a legal link can be reached (`isReachable`), the page scrolls the link into
  view, tests what is on top of it and scrolls back. It runs for the first 40 legal links only.

## The browser

`createBrowserSource()` connects over the browser protocol when `BROWSER_WS_ENDPOINT` is set. Without it, in development
(`import.meta.env.PROD` false, or no build variables at all, as in a command line check), it starts the browser from
`findLocalBrowser()`. In production without an endpoint, and in development without a local browser, it throws
`BrowserUnavailableError`.

The endpoint holds a provider token. It is never logged, never put into an error, never kept as a `cause`: the error a failed
connection throws is dropped, and a test proves the token is in neither the error nor the console. A failed connection does
not fall back to the local browser.

## Guard

The site that is checked is untrusted. `guard.ts` keeps its page from reaching a non-public address with six layers:

1. A route on the **browser context** refuses a request whose host is not public (`createHostGuard` from
   `../../public-url/guard.ts` plus `isAllowedHostname`). A context route reaches popups and workers; a route on one page does not.
   Playwright calls it for the first URL of a request only, **not for the hops of a redirect**: a public page that answers 302
   with `http://169.254.169.254/` reaches that address through the route alone.
2. A browser-protocol `Fetch` session on the page pauses **every** request, hops of a redirect and requests of workers
   included, and refuses the same way. It has to be attached before the page navigates: a request already in flight when it
   attaches keeps its hops unchecked, so the session is attached before `goto`.
3. Only the page the capture opened is loaded, and the check fails closed. A request whose frame the browser cannot name is
   let through only when it is the navigation the capture itself started (to the address it asked for, or a reload); the
   first request of a popup is refused, as is every request of any other page.
4. WebSockets are refused. A route could only forward one from this server's own network.
5. Best effort: an init script removes `RTCPeerConnection`, `WebTransport`, `Worker` and `SharedWorker` from every frame,
   because their UDP traffic passes no route and an init script never runs inside a worker, so a WebSocket opened there is
   neither refused nor seen. It lives in the page's JavaScript, so a script that finds a pristine constructor could undo it.
   Layer 6 does not depend on it.
6. The browser protocol, **before the first navigation**: `Target.setAutoAttach` with `autoAttach`, `waitForDebuggerOnStart`
   and `flatten`, filtered to the types `worker`, `shared_worker` and `service_worker`, on the page and on the browser.
    - A **dedicated worker** attaches to the page's session and waits for every client to resume it. The guard never does, and
      never detaches (detaching resumes it, measured), so while the page is loaded not one line of the worker runs. The
      browser refuses `Target.closeTarget` for a dedicated worker, which is why it is held instead of closed.
    - **A held worker runs its first statements when its page is torn down** (a reload, a close), measured with a worker whose
      script opens a WebSocket and a `fetch` to a host the guard refuses: with layer 5 left out, a WebSocket reached the host
      in about a third of the reloads (23 failed runs of 120 in one repeat of the test group, 3 to 5 of 12 in a probe) and a
      `fetch` never did, because layer 2 pauses and refuses it. No layer of the protocol sees a WebSocket of a worker
      (`Fetch` does not intercept the handshake, the context route does not reach workers). Tried without effect:
      `Runtime.terminateExecution`, offline emulation (not supported on a worker), blocked URLs and an instrumentation
      breakpoint on the worker's session. A `worker-src 'none'` policy added to the response with `Fetch.continueResponse` is not
      applied by the browser; only a fulfilled response would carry it. So layer 6 is a hold and not a wall: what keeps a worker
      from being created is layer 5, and that is the one layer a page can try to undo.
    - A **shared worker** belongs to no page, so only a session on the browser sees it. That session closes each one of this
      context; one that belongs to another context of the same browser is detached from, which lets it run unchanged.
    - Each one is passed to `onRefused`, so the capture shows the worker's address as a refused request. The request log keeps
      web addresses only, so a `blob:` or `data:` worker is stopped but not listed. That is by design and closed: every rule reads the host and party of the requests and leaves out an aborted one, so no rule can need it, and listing an address without a host would show a rule a contact that never happened (see the comment at `isWeb` in `request-log.ts`).
    - Other targets (frames from another site) are not attached to: a filter keeps them out, because a frame held at start would
      never load.

    It fails closed. A browser that does not allow a page session, a browser session or the target id of the context (a remote
    provider may not) cannot be guarded: `guardHops` throws `GuardUnavailableError`, and the state is `not-tested` with the
    reason `browser-unavailable`, never captured unguarded. `captureConsent` then skips the states after it, as it does for any
    missing browser. A provider that cannot give these sessions therefore gets no capture at all; the alternative, a capture
    with workers unchecked, is what this layer exists to prevent. The text of the browser's error is dropped: a provider's
    message can carry its endpoint and token.

**The check header.** A check of a verified domain carries a secret header (`X-Lanthari-Check`, `../check-header.ts`) that the site's owner can
let through their bot protection. The browser sends it from layer 2 and nowhere else: when the session continues a paused request it adds the
header if that request's own address is on an origin the check was granted (`https`, the verified host and its `www.` twin, the verified port), and
takes out any copy of it first. Each hop of a redirect is paused and decided alone, so a hop to another host goes without it and a return to the
site carries it again. It is never added in the context route (a header a route adds is carried over every redirect, to other hosts too), never
with `setExtraHTTPHeaders` or `extraHTTPHeaders`, and never by a script. A popup, a frame in a process of its own and a service worker are not seen
by the page's session and get none; a dedicated worker is held (layer 6). Not tested: WebSocket handshakes (refused by layer 4), `sendBeacon`, prefetch,
the upgrade of an `http` address to `https` by HSTS, and real TLS: the browser tests here run over plain `http` on this machine with a hand-built grant, so the
https-only rule is tested on its own (`check-header.test.ts`) and was checked once by hand against a local self-signed server, not in a kept browser test. Page loads over HTTP add it in `../fetch.server.ts` from the same grant, per hop. The login test of a verified site (`POST /login-test`) opens its page through the same session and so carries it the same way: `answerLoginTest` runs the test inside the grant, and `login/` itself adds nothing. The value is in no result, timeline, log or error; the
engine masks it once more in what it answers.

**After the fact, the address that answered.** The layers above judge a host by its name, and the browser resolves the name again
on its own, so a host whose DNS server answers the browser differently (DNS rebinding) is let through. `openGuardedPage` therefore
reads, for every response, the address it came from (`response.serverAddr()`) and, when it is not public and the guard did not let
the host through by name (`allow`, `policy`), counts `engine-pin-violation` in the timeline. What it does next is the mode
`ENGINE_PEER_CHECK` says (`peerCheckModeOf`, read when a page is opened):

| Mode              | What happens                                                                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `count` (default) | Judges and counts `engine-pin-violation` and `engine-pin-unverified`; the page is used as before.                                                                             |
| `enforce`         | The page is dropped: `loadDocument` answers `address-not-public` (or `address-unverified`), and a consent state is `not-tested` with that reason.                             |
| `off`             | Does not ask the browser. Also what it is whenever a proxy variable (`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`) is set or `ENGINE_PINNED_PROXY=1`: the peer is then the proxy. |

It fails closed on what it cannot tell, in `enforce`: when the browser has not answered for a response after `PEER_WAIT_MS` (waited
for once per response), or the lookup throws, whatever the cause, the page is refused as `address-unverified` and
`engine-pin-unverified` is counted. The browser fills the address when it makes the response object and fails only when the page or
the connection is gone, so a lookup that fails is not a harmless case: a script can ask for an address and close the page.

The judgement is asked again where a step is about to use what the page showed: `loadDocument` (at the load), each consent navigation,
`settle` and `snapshot` (before and after its reads), the consent state before it is given, and, for the accessibility scan, page
speed and the logged-in step, once at the end of the step (`withPageVerdict`, which also reports a page that moved itself to an address
the guard refused or robots.txt closes after the load), so a script that took the page to another host or a
late response from a non-public address after the load drops the page. The login asks again right before the credentials are typed
and right before the form is submitted. `GuardedPage.peerRefusal()` is the one question; it waits for the judgements that are in flight. A refusal stays: a later public response does not undo it.
A response that comes while a judgement waits is left for the next one, not counted as a missing answer. The logged-in step stops
reading pages at the first refusal and does not click the logout link of a page it does not trust.

**Behind the pinning proxy (`ENGINE_PINNED_PROXY=1`, default off).** The engine starts a pool of SOCKS5 proxies on its own loopback
(`src/server/pinned-proxy.ts`, `node:net`, no dependency) before it listens, and `browser-source.ts` launches every browser with a proxy of
its own: `--proxy-server=socks5://127.0.0.1:<port>`, `--proxy-bypass-list=<-loopback>`, `--disable-quic` and
`--webrtc-ip-handling-policy=disable_non_proxied_udp` (`pinning.ts`); the proxy is stopped when the browser is gone. The browser sends the
host name to the proxy and does no lookup of its own (measured), so the proxy's lookup is the only one: it resolves with `createGuardedLookup` (the
HTTP fetcher's lookup), refuses a name with any address that is not public, judges a literal address (which arrives as a "name" too) with
`isPublicIp`, and connects to the address it judged. Pages, subresources, redirects of frames from other sites, `preconnect` and anything a
worker would open all go through it. Without `<-loopback>` the browser reaches loopback, the engine's own listener included, without the proxy
seeing it: `pinned-proxy.browser.test.ts` loads every loopback form and shows the proxy sees each.

- **A refusal ends the step `blocked`.** The browser alone cannot tell a refused address from a site that is down (both are
  `ERR_SOCKS_CONNECTION_FAILED`), so the proxy reports the host and port it refused, and which proxy it was, before it answers, on a channel
  (`pinning.ts`) that each open page listens to for the proxy of its own browser; a refusal of an address the page's own main-frame document asked for sets
  `isRefused` like a refusal by name, whichever of the browser's connection and the page's request is seen first, and counts `engine-pin-refused`. A refused subresource is only a failed request.
- **Bounds.** One proxy serves one browser, so a page that opens connections without end fills its own browser's 384 places (a page that asks for 300 hosts at once peaked at 213) and no other
  check's. At most 16 browsers (proxies) at once; one past that is not launched and its step is `browser-unavailable`. The name lookups of all proxies share one limit (4 running, 64 waiting), one
  share of identical names and a cache: a judged-public answer for 10 seconds (30 at the most), a refusal or a failed lookup for 5; the dial uses only an address that was judged, so a name that changes its
  answer is dialled at the old public address for that long, never at a new private one. A client that was answered with a refusal or a failure is closed after 2 seconds whether or not it closes its side.
- **Fail closed.** Pinning on and no proxy to be had (the pool is stopped or full), or a remote browser: no browser at all
  (`BrowserUnavailableError`, so the steps are `browser-unavailable`), never one without the proxy. The port is handed out by the pool the server started
  in this process; the environment cannot name one. The self-check refuses `BROWSER_WS_ENDPOINT` together with the flag, and an engine that cannot start its first proxy does not start (exit code 1), so a
  deploy that cannot pin fails.
- **How it combines with the peer-address check.** Behind the proxy the address a response came from is the proxy's, so
  `ENGINE_PEER_CHECK` is off by design while pinning is on, whatever it says, and the start-up lines say so. Pinning off: the check runs as configured.
- **UDP**, measured with a UDP listener on this machine (`pinned-proxy.browser.test.ts`): a WebRTC connection with a STUN server sends datagrams behind the proxy unless
  `--webrtc-ip-handling-policy=disable_non_proxied_udp` is given (the `--force-` form did not change it); a WebTransport (HTTP/3) session sends none behind the proxy, with or without `--disable-quic`
  (the proxy setting makes its handshake fail) and does send without one. Layer 5 stays as a script-level third layer. Not covered: UDP that a browser opens for something not tested here.
- A source scan (`src/server/browser-launch-scan.test.ts`) fails when a file other than `browser-source.ts` launches or connects to a browser, imports the browser library as a value, or gives a browser a proxy option of its own.

**What this does not stop.** It detects, it does not prevent: the connection and the request are made before the address is known, so
a blind request to the address still happens. Worse, a main frame that was redirected to a rebound host is **same-origin with
whatever listens on that address, on any port the redirect names**, so its own script can read those services' answers and send
them to a public host before any verdict exists. What the check does is keep that page out of the report. It is a detector, not a
fence: the fence is a connection that only reaches the address that was judged. Windows that remain: a response with no address (a
cache, a `data:` document) is taken as "nothing was connected to"; a response that arrives after the last judgement of a step
is not judged for that result; a host let through by name (`allow`, `policy`, which only tests set) is exempt; and in `count`
nothing is dropped. `rebinding.browser.test.ts` serves a page from this machine under a name the guard's resolver calls public; it
is part of `pnpm test:reference`, so the reference-sites workflow runs it.

A refused request is recorded as `aborted: true`. Whether a **page** counts as refused is decided by its own main-frame document
only: a refusal says whether it belongs to a frame inside the page (`isSubframe`, set by the context route from the request's
frame and by the protocol hop from the main frame's id, read before the page navigates), and a refused frame is listed as an
aborted request without making the page blocked. `allow` (a function of the host name) lets a test serve a page from
`127.0.0.1`; a capture started from a visitor's request never passes it, and the default is public-only, which a unit test and
a browser test prove for loopback, private and link-local addresses. `withoutScriptLayer` leaves layer 5 out so that a test can
show layer 6 alone; a capture from a visitor's request never passes it either.

**Measured with a canary server on a host the guard refuses (`capture.browser.test.ts`):**

| Case                                                                                                                                                                         | Reaches the canary?                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| A popup that opens the page's own address, which redirects                                                                                                                   | No: the popup's requests are refused                                                                                                       |
| A redirect of the document of a frame from another site                                                                                                                      | No                                                                                                                                         |
| A redirect of a request a worker makes                                                                                                                                       | No                                                                                                                                         |
| A worker from a script, a `blob:` address, a `data:` address or a constructor taken from a frame the page made, and a `SharedWorker`, each opening a WebSocket and a `fetch` | No, with layer 6 alone. Each reaches it with layer 6 off and layer 5 off                                                                   |
| **A redirect of an image inside a frame from another site**                                                                                                                  | **Yes**, unless `refuseFrames` is set                                                                                                      |
| **A worker started inside a frame from another site**                                                                                                                        | **Yes** when layers 5 and 6 are the only ones (measured by hand with a probe, no test); the test shows it never starts with `refuseFrames` |

A frame from another site runs in a process of its own, with a session of its own. The session of the page does not see it,
and a session attached when the frame commits comes after the frame's first requests. So the redirect hops of what such a
frame loads are not checked. `refuseFrames: true` refuses every request a frame inside the page makes, which closes the gap
and hides any banner that lives in a frame. The default keeps frames, so a banner in a frame is still found; a deployment
whose browser can reach the server's own network should set it, or run the browser where it cannot.

Also not covered:

- A worker that a frame from another site starts. That frame is a process of its own; its workers attach to the frame, not to
  the page, so layer 6 does not see them. Layer 5 removes the constructors there, and `refuseFrames` refuses the frame's
  document, so the worker is never created. A deployment that cannot set `refuseFrames` relies on layer 5 for this case.
- UDP from a page (WebRTC, WebTransport) rests on layer 5 alone. A worker's UDP is held with the worker.
- DNS rebinding, when the pinning proxy is off: the host check resolves the name itself and the browser resolves it again. With
  `ENGINE_PINNED_PROXY=1` the proxy closes the gap for the browser the engine launches (see "Behind the pinning proxy"); a remote
  browser (`BROWSER_WS_ENDPOINT`) cannot be pinned, so the browser provider's network rules have to close it there. Without the proxy a capture must run on a
  browser that cannot reach the server's own network or the cloud metadata address.

## Snapshot fields that are heuristics

- `bannerCoversViewport`: a fixed element that spans 90 % of the viewport and is a dialog, is named like a consent tool, or sits
  at `z-index` 1000 or more.
- `buttons[].layer`: `first` for a visible button in a container that is a dialog or named like a consent tool, `second` for a
  hidden button in such a container that is itself visible.
- `buttons[].contrast`: the WCAG ratio of the text colour over the composited background colours; left out when a colour is not
  an `rgb()`, `rgba()` or `color(srgb)` value, and a gradient or an image behind the text is not seen.
- `forms[].fields`: `type:name` of each field (`email:mail`, `textarea:msg`). A value is never read.
- `challengePage`: the challenge header, a marker element, or a challenge title on a short page. A site whose own page looks like
  that is reported as not tested, never as clean.
- Storage and the form facts are read from the main frame only.
