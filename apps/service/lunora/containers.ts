import { defineContainer } from "@lunora/container";

/**
 * The site-check engine (`src/server/engine-server.ts` at the repository root) as a Cloudflare Container. The Worker reaches it through
 * `lunora/lib/engine-link.ts`; the engine answers only requests signed with `ENGINE_SECRET`, which reaches it through `secrets`.
 *
 * Two instances at most, each standard-4 (4 vCPU, 12 GiB, 20 GB disk) and each a named instance of this one class (`ENGINE_INSTANCES` in `lib/engine-link.ts`): `free` serves the
 * anonymous free check alone, `runs` serves everything else (the service's runs, the login test, alert delivery). A burst of free checks can then fill `free` and leave `runs` alone.
 * A check runs up to three browsers for up to two minutes. Both have the same image, `env`, `secrets` and `sleepAfter`, and a deploy rolls both. `sleepAfter` is the idle time before
 * an instance sleeps (a request in flight keeps it awake, so a check is never cut by it): an instance nobody calls costs nothing, so `free` runs, and is billed like `runs`, only
 * while the free check is used. `hardTimeout` is the backstop on the total time and sends SIGTERM, which the image's init passes on to the engine.
 *
 * `maxInstances` here and `max_instances` in `wrangler.jsonc` are the same number: the cap is wrangler's, and a call to a name beyond it finds no instance.
 */
// lunora-advisor-exempt container_oversized_instance -- a check runs up to three browsers at once; on 2 vCPUs (standard-3) the first check in production ran out of its 120 s window and skipped 23 steps, so the next size up (4 vCPU) is used until a measurement says a smaller one holds
export const engine = defineContainer({
    defaultPort: 8080,
    // The engine's job is to read customers' public sites. What it may not reach (private ranges) is refused by its own address guard: the platform
    // blocks nothing there that has been shown (`allowedHosts` matches names, not addresses).
    enableInternet: true,
    // What the browser steps do with the address a page was served from (`src/lib/site-check/capture/browser-session.ts`): `count` judges and counts it in the check's
    // timeline but uses the page as before, `enforce` drops a page served from an address that is not public, `off` does not ask the browser. To switch it, change the value here
    // and deploy: a new value reaches the engine when its next instance starts. It is `enforce` from the launch deploy on. If the first real check on the deployed engine
    // shows every page as `address-unverified`, set it back to `count`: that is this line only.
    // `ENGINE_PINNED_PROXY` (default off, so not passed here) puts every browser connection behind a pinning proxy of the engine's own; it is set here, as `ENGINE_PINNED_PROXY: "1"`, by its own change after the
    // owner has seen a deployed engine pass its checks. While it is on, the peer-address check above is off by design (the address a response came from is the proxy's). See `docs/deploy-env.md`.
    env: { ENGINE_PEER_CHECK: "enforce" },
    // Counted from the start of the instance, busy or not, and ends it with SIGTERM: an instance can be cut in the middle of a check when it has had
    // traffic for this long without ever sleeping. Hours, so that is rare; the number is a guess, not a measurement.
    hardTimeout: "2h",
    // The context of a build is the directory of the Dockerfile, and the engine's sources are not under `apps/service`: the file sits at the repository root.
    image: "../../Dockerfile.engine",
    instanceType: "standard-4",
    maxInstances: 2,
    // The engine answers `/health` without a signature: a request is held back until it answers 200.
    readyOn: [{ path: "/health" }],
    secrets: ["ENGINE_SECRET"],
    sleepAfter: "2m",
});
