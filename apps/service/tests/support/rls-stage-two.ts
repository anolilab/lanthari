/**
 * The functions of stage 2 of the row-level security rollout: every function that reaches one of the 27 tables of one organisation each
 * (`ORGANIZATION_TABLES` in `lunora/policies`) and is not on stage 1's list, as `module -> public and internal export names`.
 *
 * 144 functions in 25 files (73 public, 71 internal), found by following every procedure through the helpers it calls to the tables it names.
 * `privacy.eraseOrganization` reaches 27 tables and is on stage 1's list already; it takes the same system policies, which now also cover them.
 * `tests/unit/authz.test.ts` fails when a function of this list does not use the shared builder, when a procedure of these files is on no list, and
 * when a procedure outside them names one of the tables.
 */
export const STAGE_TWO: Record<string, { internal: string[]; public: string[] }> = {
    activity: { internal: ["recordSystem"], public: ["forOrganization", "forRun", "forSite"] },
    "alert-channels": { internal: ["addCheck", "forAlert", "forTest", "insert", "recordReceipt", "setDestination", "staleDestinations"], public: ["list", "remove", "setEnabled"] },
    alerts: { internal: ["claim", "claimChannels", "deliverData", "release", "unsubscribe"], public: [] },
    "api-access": { internal: ["allowed"], public: ["access"] },
    branding: { internal: [], public: ["get", "set"] },
    changes: { internal: ["record", "recordTexts"], public: ["list", "setSettings", "settings", "textDiff"] },
    "check-header": { internal: ["current", "ensure", "replace"], public: [] },
    "client-records": { internal: [], public: ["create", "get", "list", "remove", "rename"] },
    clients: { internal: ["activate", "addContactChecked", "checkInvite", "clear", "dropExpired", "dropInvite", "recordSignIn"], public: ["cancelInvite", "exportCsv", "findings", "history", "invite", "overview", "removeContact", "run", "site", "sites"] },
    "contact-caps": { internal: ["applyCaps"], public: [] },
    "data-export": { internal: ["collectBulk", "collectCore", "recordExport"], public: [] },
    dev: { internal: [], public: ["ageRuns", "runScheduledNow", "seedDemo", "sendClientReportNow", "skipVerification"] },
    findings: { internal: ["applyAssignee", "clearAssignee"], public: ["across", "exportAcross", "list", "setStatus", "setStatusMany"] },
    inventory: { internal: ["begin", "close", "miss", "record", "snapshot"], public: ["list", "summary"] },
    "manual-checks": { internal: ["clearTester"], public: ["list", "record"] },
    "monthly-report": { internal: ["claim", "fire", "markSent", "release", "reportData", "unsubscribe"], public: [] },
    referralLink: { internal: [], public: ["request"] },
    "result-mails": { internal: ["data", "switchOff"], public: [] },
    runs: { internal: ["claimCrawlerVisit", "eraseSiteRuns", "fail", "finish", "pruneOrganization", "runState", "runTarget", "scheduled", "shareAllowed"], public: ["budget", "exportCsv", "exportReport", "get", "list", "sharedReport", "sharedShotAccess", "shotAccess", "start"] },
    "saas/index": { internal: [], public: ["archiveProject", "createProject", "overview"] },
    "site-logins": { internal: ["forRun", "recordResult", "setCheck", "store"], public: ["get", "remove"] },
    sites: { internal: ["applyPlan", "applyTrial", "nextOpenProofs", "recordVerification", "rescheduleRecheck", "reserveCheck", "verificationTarget"], public: ["addPage", "checkAddress", "create", "createMany", "get", "list", "openProofs", "remove", "removePage", "setPaused", "update"] },
    statement: { internal: [], public: ["draft", "get"] },
    team: { internal: ["recordAccountDeleted", "recordSupportAccess", "recordTokenEvent", "recordTokensDropped"], public: ["activity"] },
    "terms-acceptance": { internal: ["record"], public: ["answer", "pending"] },
};

/**
 * The other procedures exported from the same files, which take no shared builder, and why. A procedure of these files that is on neither this
 * list nor `STAGE_TWO` nor stage 1's lists fails `tests/unit/authz.test.ts`: a new function that reads a table through a helper must be put
 * on a builder, or listed here by someone who looked.
 */
export const STAGE_TWO_EXEMPT: Record<string, { names: string[]; reason: string }[]> = {
    "alert-channels": [{ names: ["add", "test"], reason: "actions: no `ctx.db`; they reach the channels through the covered internal functions (`insert`, `forTest`, `recordReceipt`)" }],
    alerts: [
        { names: ["deliver"], reason: "an action (the queue's consumer): reads and writes only through the covered internal functions (`deliverData`, `claim`, `release`)" },
        { names: ["requestUnsubscribe"], reason: "touches no table of the stages: it schedules `unsubscribe`, which is covered" },
    ],
    "check-header": [{ names: ["get", "rotate"], reason: "actions: the header is sealed and unsealed in the action; the rows are read and written through `current`, `ensure` and `replace`, which are covered" }],
    clients: [{ names: ["addContact"], reason: "an action: it calls the covered `addContactChecked`" }],
    "data-export": [{ names: ["build"], reason: "an action: it reads through `collectCore` and `collectBulk` and writes through `recordExport`, which are covered" }],
    "monthly-report": [
        { names: ["deliver", "resolveUnsubscribe"], reason: "actions: they reach the rows through `reportData`, `claim`, `release`, `markSent` and `unsubscribe`, which are covered" },
        { names: ["requestUnsubscribe"], reason: "touches no table of the stages: it schedules `unsubscribe`, which is covered" },
    ],
    "result-mails": [
        { names: ["deliver"], reason: "an action (the queue's consumer): reads and writes only through `data` and the covered functions of `alerts` (`claim`, `release`)" },
        { names: ["requestSwitchOff", "switchOffFor"], reason: "touch no table of the stages: the first schedules the second, an action that writes through `switchOff`, which is covered" },
    ],
    runs: [{ names: ["execute"], reason: "an action: it reaches the tables through `runTarget`, `finish` and `fail`, which are covered" }],
    "site-logins": [{ names: ["set", "test"], reason: "actions: the password is sealed in the action; the row is written through `store` and `recordResult`, which are covered" }],
};
