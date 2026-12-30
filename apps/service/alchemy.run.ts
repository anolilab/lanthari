/**
 * The Cloudflare resources the service needs, as an Alchemy 2 stack. It creates (or adopts, by name) what `lunora deploy` cannot
 * create: the D1 database, the two R2 buckets and the alert queues. It does NOT ship the Worker. `lunora deploy` keeps doing that,
 * because it owns the things Alchemy would skip: codegen, the schema-drift gate, the Vite client build, the binding and Durable
 * Object migration reconcile into `wrangler.jsonc`, the secrets gate and the health check. One owner per setting:
 *
 *   Alchemy: D1 `lanthari-db`, R2 `lunora-backups` and `lanthari-finding-shots`, queues `alert-queue` and `alert-queue-dlq`, the Studio's
 *   Zero Trust Access application (and the one-time PIN login method) and the Turnstile widget "Lanthari production": all three
 *   already exist, are found by name or domain and adopted, and are retained. Their values are in `infra/edge.ts`.
 *   `lunora deploy` / `wrangler.jsonc`: the Worker, its bindings, Durable Objects and their migrations, queue consumers, cron
 *   triggers, `vars`, `send_email`, `ratelimits`, `version_metadata`, and the engine's container application `lanthari-enginecontainer`
 *   (the `containers` block). Secrets: `wrangler secret put` / `lunora env push`.
 *
 *   Also Alchemy since 2026-12-19, all retained, all set by hand first and adopted by what identifies them: the zone's Always Use HTTPS, minimum TLS and
 *   HSTS settings, the DMARC record, three notification policies and the mail rule that forwards the support address (`infra/edge.ts`).
 *
 * NOT here, on purpose: the Zero Trust Access application on `lanthari.de` itself and its two bypasses (they were made by hand and are taken off
 * by hand, so declaring them would have to be undone with the launch), Email Routing itself, its catch-all and the records it manages, the
 * account's budget alert, and the engine's container application (a second owner next to wrangler: see "Alchemy and the engine container" in
 * the README), the Access organization (every apply would write its whole state back) and the built-in Cloudflare login method (only
 * looked up, for its id: declaring it would write an empty configuration over the account-member restriction).
 *
 * Both buckets are in the EU jurisdiction, like the database. A bucket's jurisdiction cannot be changed after it exists, and its
 * `wrangler.jsonc` binding must carry the same `"jurisdiction": "eu"`, or the Worker looks in the default location and finds nothing.
 *
 *   pnpm infra:plan                          preview, changes nothing
 *   pnpm infra:deploy                        creates what is missing, asks first
 *
 * After the first deploy, paste the printed `databaseId` over the placeholder in `wrangler.jsonc` (`d1_databases[0].database_id`).
 * The Access applications need `ACCESS_OWNER_EMAIL` (the owner's address), the notification policies `CLOUDFLARE_NOTIFICATION_EMAIL` (the address they
 * write to) and the mail rule `SUPPORT_FORWARD_EMAIL` (the address it forwards to), all three kept out of the repository, and the token needs Access and Turnstile in Edit, plus Zone
 * Settings, DNS, Notifications and Email Routing Rules (read for a plan, Edit for an apply); without a variable the program stops with a message before
 * it touches anything. Alchemy also needs `CLOUDFLARE_ACCOUNT_ID` next to the token when no profile is set up.
 * State is kept in `.alchemy/` (git-ignored; the widget's secret lands in it). A lost state is recoverable: `AdoptPolicy.adopt`
 * re-adopts the resources by name or domain. Swap `localState()` for `Cloudflare.state()` to keep it in the account instead once more
 * than one person deploys (README, "State").
 */
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { localState } from "alchemy/State";
import { Effect } from "effect";

import { accessApplications, dmarcRecord, notificationEmail, notificationPolicies, ownerEmail, ownerPolicy, supportForwardEmail, supportRoute, turnstileWidget, ZONE_NAME, zoneSettings } from "./infra/edge.ts";

export default Alchemy.Stack(
    "lanthari",
    { providers: Cloudflare.providers(), state: localState() },
    Effect.gen(function* () {
        // better-auth's users, sessions and members live here: the EU jurisdiction keeps them in the EU, and it cannot be changed
        // after the database exists. Retained: removing this line from the stack must never delete the accounts.
        const db = yield* Cloudflare.D1.Database("DB", { jurisdiction: "eu", name: "lanthari-db" }).pipe(Alchemy.RemovalPolicy.retain());

        // The nightly NDJSON snapshots of every organisation shard (`backupCron` in `lunora/server.ts`). Retained for the same reason.
        // Orphaned parts of an interrupted multipart upload are billed but invisible in a listing (`lunora doctor` asks for this rule).
        const abortStaleUploads = { abortMultipartUploadsTransition: { condition: { maxAge: 7 * 24 * 60 * 60, type: "Age" } }, id: "abort-stale-uploads" } as const;
        // How long a snapshot is kept: the privacy notice promises it. Every snapshot is one complete NDJSON file plus its manifest,
        // restored on its own (no base object, no chain), so the bucket may delete any object past this age. Keep `backupRetain` in
        // `lunora/server.ts` equal (one snapshot a night), and read "Backups and restore" in the README before changing it.
        const BACKUP_RETENTION_DAYS = 30;
        const backups = yield* Cloudflare.R2.Bucket("BACKUP_BUCKET", {
            jurisdiction: "eu",
            lifecycleRules: [
                abortStaleUploads,
                { deleteObjectsTransition: { condition: { maxAge: BACKUP_RETENTION_DAYS * 24 * 60 * 60, type: "Age" } }, id: `delete-after-${String(BACKUP_RETENTION_DAYS)}-days` },
            ],
            name: "lunora-backups",
        }).pipe(Alchemy.RemovalPolicy.retain());

        // The clipped pictures of the elements a finding names (plan 035, part B). Customers' pages can show personal data, so the
        // bucket is in the EU as well. Retained like the other data stores: pictures are deleted per run by the service, not by the stack.
        const shots = yield* Cloudflare.R2.Bucket("SHOTS_BUCKET", {
            jurisdiction: "eu",
            // The backstop behind the service's own deletion with the run: the longest plan keeps a run 730 days, so nothing is older than 760.
            lifecycleRules: [abortStaleUploads, { deleteObjectsTransition: { condition: { maxAge: 760 * 24 * 60 * 60, type: "Age" } }, id: "delete-after-760-days" }],
            name: "lanthari-finding-shots",
        }).pipe(Alchemy.RemovalPolicy.retain());

        // The consumers are declared in `wrangler.jsonc` and attached by `lunora deploy`; a consumer here would need the Worker.
        const alerts = yield* Cloudflare.Queues.Queue("ALERT_QUEUE", { name: "alert-queue" });
        const alertsDeadLetters = yield* Cloudflare.Queues.Queue("ALERT_QUEUE_DLQ", { name: "alert-queue-dlq" });

        // The login methods of the Access account. The built-in Cloudflare one (restricted to the account's members) is only looked up, for
        // the id its policy rule needs: declaring it would send an empty configuration over that restriction. One-time PIN has no
        // configuration, so each run updates it with the same content; its name is not set, so it keeps the live one. Retained: removing the line must
        // not remove the login method every application falls back on.
        const cloudflareLogin = Cloudflare.Access.IdentityProvider.lookup({ type: "cloudflare" });
        yield* Cloudflare.Access.IdentityProvider("OTP", { type: "onetimepin" }).pipe(Alchemy.RemovalPolicy.retain());

        // Read inside the program, so a missing address stops it with a message (and so a test can import `infra/edge.ts` without one).
        const owner = ownerEmail(process.env.ACCESS_OWNER_EMAIL);

        // Retained: deleting an application would take the gate off its domain (the Studio's).
        const applications = yield* Effect.forEach(accessApplications, (application) =>
            Cloudflare.Access.Application(`Access${application.key}`, {
                domain: application.domain,
                name: application.name,
                policies: [ownerPolicy(owner, cloudflareLogin.identityProviderId)],
                sessionDuration: application.sessionDuration,
                type: "self_hosted",
            }).pipe(Alchemy.RemovalPolicy.retain()),
        );

        // The widget behind `VITE_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`. Adopted by its exact name; a name nobody has would create a
        // new widget with a new site key and secret, which breaks the free check. Its secret is not an output of this stack.
        const widget = yield* Cloudflare.Turnstile.Widget("Turnstile", { ...turnstileWidget, domains: [...turnstileWidget.domains] }).pipe(Alchemy.RemovalPolicy.retain());

        // The zone's security settings, the DMARC record, the notification policies and the support address's mail rule: what was set by hand on 2026-12-19,
        // adopted by what identifies each (see `infra/edge.ts`) and retained, so removing a line here removes nothing from the account. The zone is only
        // looked up, so no zone id is written down.
        const zone = Cloudflare.Zone.Zone.lookup({ name: ZONE_NAME });

        yield* Effect.forEach(zoneSettings, (setting) =>
            Cloudflare.Zone.Setting(setting.key, { settingId: setting.settingId, value: setting.value, zoneId: zone.zoneId }).pipe(Alchemy.RemovalPolicy.retain()),
        );

        yield* Cloudflare.DNS.Record("Dmarc", { ...dmarcRecord, zoneId: zone.zoneId }).pipe(Alchemy.RemovalPolicy.retain());

        const notifyAddress = notificationEmail(process.env.CLOUDFLARE_NOTIFICATION_EMAIL);

        yield* Effect.forEach(notificationPolicies, (policy) =>
            Cloudflare.Alerting.NotificationPolicy(policy.key, {
                alertType: policy.alertType,
                description: policy.description,
                enabled: true,
                // The arrays are copied: the data in `infra/edge.ts` is readonly, the provider's input type is not.
                ...("filters" in policy ? { filters: { incidentImpact: [...policy.filters.incidentImpact] } } : {}),
                mechanisms: { email: [{ id: notifyAddress }] },
                name: policy.name,
            }).pipe(Alchemy.RemovalPolicy.retain()),
        );

        // The destination is a verified address of the account, only looked up: its verification and its removal stay with the account.
        const destination = Cloudflare.Email.Address.lookup({ email: supportForwardEmail(process.env.SUPPORT_FORWARD_EMAIL) });

        yield* Cloudflare.Email.Rule("SupportForward", {
            actions: [{ type: "forward", value: [destination.email] }],
            matchers: [supportRoute.matcher],
            name: supportRoute.name,
            priority: supportRoute.priority,
            zone: ZONE_NAME,
        }).pipe(Alchemy.RemovalPolicy.retain());

        return {
            alertQueue: alerts.queueName,
            alertQueueDeadLetters: alertsDeadLetters.queueName,
            backupBucket: backups.bucketName,
            databaseId: db.databaseId,
            findingShotsBucket: shots.bucketName,
            // Audience tags are identifiers, not secrets. The first one must equal `ACCESS_AUD` in `apps/studio/wrangler.jsonc`: if it does not,
            // the apply took a different application than the Studio's.
            studioAccessAud: applications[0].aud,
            turnstileSiteKey: widget.sitekey,
        };
    })
        // Adopt what already exists by name instead of failing on it (the same as `alchemy deploy --adopt`).
        .pipe(Alchemy.AdoptPolicy.adopt(true)),
);
