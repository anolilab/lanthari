/**
 * Demo data for the local stack: `pnpm service:seed` (the dev server must be running: `pnpm service:dev`).
 *
 * Creates the logins below, an Agency organisation paid through the dev payment provider with four sites in four states
 * (fully checked, partly checked, paused, waiting for proof of ownership) and a Free organisation with one site. Runs come
 * from a recorded engine report (`tests/fixtures/reports/sample-de.json`), so seeding checks no site. Running it again
 * replaces the demo organisations with fresh ones; the logins stay.
 */
import { readFileSync } from "node:fs";

import type { Session } from "../tests/integration/harness";
import { addMember, BASE, createOrganization, makePlatformAdmin, rpc, serverUp, signIn } from "../tests/integration/harness";

const PASSWORD = "Test-Passw0rd-1!";

interface Report {
    counts: { high: number; total: number } & Record<string, number>;
    findings: Record<string, unknown>[];
    notTested: ({ state: string } & Record<string, unknown>)[];
    site: string;
}

const devVars = ((): string => {
    try {
        return readFileSync(".dev.vars", "utf8");
    } catch {
        return "";
    }
})();
const devPayments = /^PAYMENT_PROVIDER="?dev"?$/m.test(devVars);

if (!(await serverUp())) {
    process.stderr.write(`No dev server at ${BASE}: start it with \`pnpm service:dev\`, then seed.\n`);
    process.exit(1);
}

const recorded = JSON.parse(readFileSync(new URL("../tests/fixtures/reports/sample-de.json", import.meta.url), "utf8")) as Report;

/** The recorded report as if it had checked `host`: its addresses point at the demo site. */
const reportFor = (host: string, change: (report: Report) => Report = (report) => report): string =>
    JSON.stringify(change(JSON.parse(JSON.stringify(recorded).replaceAll(recorded.site, host)) as Report));
/** Every check ran: only what does not apply is left "not tested", so the run is complete. */
const complete = (report: Report): Report => ({ ...report, notTested: report.notTested.filter((entry) => entry.state === "not-applicable") });
/** The consent states had no browser, as on a check without one: the run is partial. */
const partial = (report: Report): Report => ({
    ...complete(report),
    findings: report.findings.filter((finding) => finding["group"] !== "consent"),
    notTested: [
        ...complete(report).notTested,
        { group: "consent", id: "NT-demo", reason: "Für diese Prüfung stand kein Browser zur Verfügung.", reasonCode: "browser-unavailable", ruleId: "consent-added-without-click", state: "not-tested", title: "Ohne Klick im Banner kommt nach dem erneuten Laden etwas hinzu" },
    ],
});
const withoutFirstFinding = (report: Report): Report => ({ ...complete(report), findings: report.findings.slice(1) });
const withNewHigh = (host: string) => (report: Report): Report => ({
    ...complete(report),
    counts: { ...report.counts, high: report.counts.high + 1, total: report.counts.total + 1 },
    findings: [
        ...report.findings,
        {
            ...report.findings[0],
            anchor: "demo-new-cookie|_fbp",
            id: "F-demo-new",
            observation: `Cookie \`_fbp\` wird vor der Einwilligung auf \`https://${host}/\` gesetzt.`,
            ruleId: "demo-new-cookie",
            severity: "high",
            title: "Cookie vor der Einwilligung",
        },
    ],
});

const seedSites = async (owner: Session, organizationId: string, plan: "agency" | "free", sites: unknown[]): Promise<void> => {
    const result = await rpc(owner, "dev:seedDemo", { plan, sites }, organizationId);

    if (!result.ok) {
        throw new Error(`seeding failed: ${result.code ?? ""} ${result.message ?? ""}`);
    }
};

/** Subscribes the organisation to Agency through the dev provider's checkout, as a customer would. */
const subscribe = async (owner: Session): Promise<boolean> => {
    if (!devPayments) {
        return false;
    }

    const existing = await rpc<{ state: string }[]>(owner, "payment:mySubscriptions", {});

    if (existing.ok && existing.value?.some((row) => row.state !== "canceled")) {
        return true;
    }

    const checkout = await rpc<{ url: string }>(owner, "payment:checkout", { priceId: "prod_agency" });

    if (!checkout.ok || checkout.value === undefined) {
        throw new Error(`checkout failed: ${checkout.code ?? ""} ${checkout.message ?? ""}`);
    }

    const paid = await fetch(checkout.value.url, { body: new URLSearchParams({ action: "pay" }), method: "POST", redirect: "manual" });

    return paid.status === 303;
};

const logins = {
    admin: { email: "demo-admin@example.com", name: "Demo Admin" },
    member: { email: "demo-member@example.com", name: "Demo Mitglied" },
    owner: { email: "demo-owner@example.com", name: "Demo Inhaberin" },
    platform: { email: "demo-platform@example.com", name: "Demo Plattform" },
    solo: { email: "demo-solo@example.com", name: "Demo Einzel" },
    viewer: { email: "demo-viewer@example.com", name: "Demo Lesend" },
} as const;

const owner = await signIn(logins.owner.email, logins.owner.name);
const agency = await createOrganization(owner, "Demo Agentur");
const paid = await subscribe(owner);

await seedSites(owner, agency, "agency", [
    {
        address: "beispiel-shop.de",
        client: "Kunde A",
        name: "Beispiel Shop",
        pinned: ["/kontakt", "/agb"],
        recipients: [logins.owner.email],
        reports: [reportFor("beispiel-shop.de", withoutFirstFinding), reportFor("beispiel-shop.de", complete), reportFor("beispiel-shop.de", withNewHigh("beispiel-shop.de"))],
        verified: true,
    },
    { address: "weingut-demo.de", client: "Kunde B", name: "Weingut Demo", reports: [reportFor("weingut-demo.de", partial)], verified: true },
    { address: "praxis-demo.de", client: "Kunde C", name: "Praxis Demo", paused: true, reports: [reportFor("praxis-demo.de", complete)], verified: true },
    { address: "neu-in-arbeit.de", name: "Noch ohne Nachweis", reports: [], verified: false },
]);

const team: [keyof typeof logins, string][] = [
    ["admin", "admin"],
    ["member", "member"],
    ["viewer", "viewer"],
];

for (const [key, role] of team) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- the members are created one after another, in a fixed order
    await addMember(agency, await signIn(logins[key].email, logins[key].name), role);
}

// The members went in directly, past the hook that counts seats; saving the organisation once counts them again.
await fetch(`${BASE}/api/auth/organization/update`, {
    body: JSON.stringify({ data: { name: "Demo Agentur" }, organizationId: agency }),
    headers: { "content-type": "application/json", cookie: owner.cookie, origin: BASE },
    method: "POST",
});

const solo = await signIn(logins.solo.email, logins.solo.name);
const free = await createOrganization(solo, "Demo Einzelkunde");

await seedSites(solo, free, "free", [{ address: "einzel-demo.de", name: "Einzel Demo", reports: [reportFor("einzel-demo.de", complete)], verified: true }]);

makePlatformAdmin(await signIn(logins.platform.email, logins.platform.name));

const rows: [string, string, string][] = [
    [logins.owner.email, "Inhaberin", `Demo Agentur (Agency${paid ? ", über den Entwicklungs-Zahlungsanbieter bezahlt" : ", ohne Abo: PAYMENT_PROVIDER ist nicht dev"})`],
    [logins.admin.email, "Admin", "Demo Agentur"],
    [logins.member.email, "Mitglied", "Demo Agentur"],
    [logins.viewer.email, "Lesend", "Demo Agentur"],
    [logins.solo.email, "Inhaber", "Demo Einzelkunde (Free)"],
    [logins.platform.email, "Plattform-Admin", "Admin-Ansicht und Support-Zugriff"],
];

process.stdout.write(
    [
        "",
        `Demo data is ready at ${BASE}. Every login uses the password ${PASSWORD}`,
        "",
        ...rows.map(([email, role, where]) => `  ${email.padEnd(28)} ${role.padEnd(16)} ${where}`),
        "",
    ].join("\n"),
);
