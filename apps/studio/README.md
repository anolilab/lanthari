# Studio

The Lunora Studio (data, functions, logs, schema) for the production deployment, on `studio.lanthari.de`.

Production serves no Studio of its own, and its admin API (`/_lunora/admin/*`) is only guarded by the admin bearer token. This app hosts the console on its own hostname behind Cloudflare Access:

- **Access** (Zero Trust, application "Lanthari Studio", a one-email allow policy) is the first gate.
- **The Worker** (`src/worker.ts`) checks the Access token itself (signature, issuer, audience) and answers 403 without a valid one, so a mistake in the Access application cannot expose the console. `ACCESS_AUD` empty means everything answers 403.
- **The admin token** is the second gate, held by the Worker: a named, expiring token of the app (`STUDIO_ADMIN_TOKEN`, a Worker secret) that the Worker puts on every forwarded call. The browser never sees it, and the page only carries a placeholder so the console does not ask for one. It cannot manage tokens. The live view has its own token: the app lets a token with the scope `studio:live` (and nothing else) mint the short-lived token that opens the console's live connection, so the Worker may hold one as `STUDIO_LIVE_TOKEN` (it held the root token under the name `STUDIO_ROOT_TOKEN` until 2026-12-19; the root token is no longer in this Worker). It is optional, and the Worker uses it for nothing but that mint. The console asks for the live token as before and is handed a stand-in; the Worker mints the real one over the service binding when the socket opens and puts it on the socket's address itself, so neither the root token nor the minted one reaches the browser. That token lets the connection act as an admin (the app does not run its tenant check on it), which is why it stays in the Worker. Without the secret the console works without live updates. The Worker adds the named token only to requests the console itself makes (`Sec-Fetch-Site: same-origin`, and an `Origin` equal to the Studio's on upgrades), so a page on another site cannot use the browser's Access login to reach the admin API through it.
- **The browser only talks to `studio.lanthari.de`.** The Worker forwards `/_lunora/*` to the app through a service binding, dropping cookies and Access headers. No CORS or origin setting of the app is widened.
- `workers_dev` and `preview_urls` are off, so there is no address outside Access.

`lanthari.de/_lunora/admin/*` itself is still public behind the bearer token alone.

## Deploy

The release pipeline (`.github/workflows/deploy.yml`, job `studio`) deploys it after the app, and only when the Studio changed since the previous release tag: a change in `apps/studio`, or in the pinned version of `@lunora/studio` or `jose`. The first release always deploys it. By hand:

```bash
pnpm --filter studio run wrangler:deploy      # builds, then wrangler deploy; needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID
```

The app Worker (`lanthari`) must exist first (service binding). The token is made with `lunora admin-token create studio --prod --expires-days 365` (needs the root token) and stored with `wrangler secret put STUDIO_ADMIN_TOKEN`; it expires after a year, so renew it then: create a new one, put the secret, revoke the old one with `lunora admin-token revoke studio --prod`. Without the secret the console answers 503 on every call to the app. For the live view also make a token with `lunora admin-token create studio-live --scope studio:live --prod --expires-days 365` and `wrangler secret put STUDIO_LIVE_TOKEN`; renew it the same way before it expires.

## Another account or domain

Create a self-hosted Access application for the new hostname with an allow policy, put its audience tag into `ACCESS_AUD`, the team domain into `ACCESS_TEAM_DOMAIN`, and change the route and the service name in `wrangler.jsonc`.
