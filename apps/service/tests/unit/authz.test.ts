import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { authorizeShard } from "../../lunora/authorize-shard";
import { can, PERMISSIONS, rolesOf } from "../../lunora/authz";
import { CLIENT_PROCEDURES, CLIENTS_MANAGE_PROCEDURES } from "../../lunora/lib/permissions";
import { LUNORA_FUNCTIONS } from "../../lunora/_generated/functions";
import * as abuseModule from "../../lunora/abuse";
import * as activityModule from "../../lunora/activity";
import * as alertChannelsModule from "../../lunora/alert-channels";
import * as alertsModule from "../../lunora/alerts";
import * as apiAccessModule from "../../lunora/api-access";
import * as billingNoticesModule from "../../lunora/billing-notices";
import * as brandingModule from "../../lunora/branding";
import * as changesModule from "../../lunora/changes";
import * as checkHeaderModule from "../../lunora/check-header";
import * as clientRecordsModule from "../../lunora/client-records";
import * as clientsModule from "../../lunora/clients";
import * as dataExportModule from "../../lunora/data-export";
import * as devModule from "../../lunora/dev";
import * as findingsModule from "../../lunora/findings";
import * as inventoryModule from "../../lunora/inventory";
import * as manualChecksModule from "../../lunora/manual-checks";
import * as metricsModule from "../../lunora/metrics";
import * as monthlyReportModule from "../../lunora/monthly-report";
import * as publicChecksModule from "../../lunora/public-checks";
import * as referralLinkModule from "../../lunora/referralLink";
import * as resultMailsModule from "../../lunora/result-mails";
import * as runsModule from "../../lunora/runs";
import * as seatsModule from "../../lunora/seats";
import * as siteLoginsModule from "../../lunora/site-logins";
import * as sitesModule from "../../lunora/sites";
import * as statementModule from "../../lunora/statement";
import * as teamModule from "../../lunora/team";
import * as termsAcceptanceModule from "../../lunora/terms-acceptance";
import * as contactCapsModule from "../../lunora/contact-caps";
import * as paymentModule from "../../lunora/payment/index";
import { ORGANIZATION_TABLES, policies, ROOT_TABLES, SHARED_TABLES } from "../../lunora/policies/index";
import * as presenceModule from "../../lunora/presence/index";
import * as privacyModule from "../../lunora/privacy";
import * as referralsModule from "../../lunora/referrals";
import * as retentionModule from "../../lunora/retention";
import * as saasModule from "../../lunora/saas/index";
import * as trialsModule from "../../lunora/trials";
import { clientRows, dotted, PROCEDURES } from "../support/client-procedures";
import { STAGE_ONE, STAGE_ONE_EXEMPT } from "../support/rls-stage-one";
import { STAGE_TWO, STAGE_TWO_EXEMPT } from "../support/rls-stage-two";
import { NO_STEP, STAGE_THREE } from "../support/rls-stage-three";
import schema from "../../lunora/schema";

vi.mock("cloudflare:workers", () => ({ env: {} }));

describe("role matrix", () => {
    it("a viewer reads and nothing else", () => {
        const allowed = Object.entries(PERMISSIONS)
            .filter(([, roles]) => (roles as readonly string[]).includes("viewer"))
            .map(([action]) => action);

        expect(allowed.sort()).toEqual(["activity.read", "findings.read", "runs.read", "runs.shots", "sites.read"]);
    });

    it("a member may start runs but not change sites", () => {
        expect(can("member", "runs.start")).toBe(true);
        expect(can("member", "sites.create")).toBe(false);
        expect(can("member", "pages.manage")).toBe(false);
    });

    it("admin and owner manage; every action lists owner", () => {
        for (const [action, roles] of Object.entries(PERMISSIONS)) {
            expect(roles as readonly string[], action).toContain("owner");
        }

        expect(can("admin", "sites.remove")).toBe(true);
    });

    it("reads comma-joined roles and ignores unknown ones", () => {
        expect(rolesOf("viewer, member")).toEqual(["viewer", "member"]);
        expect(rolesOf("superuser")).toEqual([]);
        expect(can("superuser", "sites.read")).toBe(false);
        expect(can(undefined, "sites.read")).toBe(false);
        expect(can("viewer,admin", "sites.create")).toBe(true);
    });
});

/** Our own modules: every public function must name an action from the matrix. */
const OWN_MODULES = ["alert-channels", "assignees", "branding", "client-records", "check-header", "data-export", "sites", "verification", "runs", "sharing", "dev", "team", "terms-acceptance", "findings", "manual-checks", "statement", "tokens", "api-keys", "api-access", "referralLink", "referrals"];

describe("every public function is behind the matrix", () => {
    for (const name of OWN_MODULES) {
        const source = readFileSync(join(__dirname, `../../lunora/${name}.ts`), "utf8");
        const exported = [...source.matchAll(/export const (\w+) = (query|mutation|action|internalMutation|internalQuery|internalAction|rlsQuery|rlsMutation|rlsInternalQuery|rlsInternalMutation)\b/g)];

        it(`${name}: finds its functions`, () => {
            expect(exported.length).toBeGreaterThan(0);
        });

        for (const [, fn, kind] of exported) {
            // `runs.sharedReport` and `runs.sharedShotAccess` are the two functions a share link's pseudo user may call; they check that identity themselves.
            if (/^(?:rls)?[iI]nternal/.test(kind!) || `${name}.${fn}` === "runs.sharedReport" || `${name}.${fn}` === "runs.sharedShotAccess") {
                continue;
            }

            it(`${name}.${fn} calls requireAction or requireRootAction with a known action`, () => {
                const start = source.indexOf(`export const ${fn} =`);
                const next = source.indexOf("\nexport const ", start + 1);
                const body = source.slice(start, next === -1 ? undefined : next);
                const used = [...body.matchAll(/require(?:Root)?Action\(ctx, "([\w.]+)"/g)].map((match) => match[1]!);

                // The platform admin's functions are gated by the role, not by the organisation's matrix.
                expect(used.length > 0 || body.includes("requirePlatformAdmin(ctx)")).toBe(true);

                for (const action of used) {
                    expect(Object.keys(PERMISSIONS), action).toContain(action);
                }
            });
        }
    }
});

/** The public procedures the code generator found, as `module:function`. */
const generatedProcedures = (): string[] => [...readFileSync(join(__dirname, "../../lunora/_generated/api.ts"), "utf8").matchAll(/__lunoraRef: "([^"]+)"/g)].map((match) => match[1]!);

/** The source file of a generated module name: `manual_checks` is `manual-checks.ts`, `payment` is `payment/index.ts`. */
const sourceOf = (module: string): string => {
    const candidates = [`${module}.ts`, `${module.replaceAll("_", "-")}.ts`, `${module}/index.ts`];
    const found = candidates.find((name) => existsSync(join(__dirname, `../../lunora/${name}`)));

    if (found === undefined) {
        throw new Error(`no source for ${module}`);
    }

    return readFileSync(join(__dirname, `../../lunora/${found}`), "utf8");
};

const bodyOf = (source: string, fn: string): string => {
    const start = source.indexOf(`export const ${fn} =`);
    const next = source.indexOf("\nexport const ", start + 1);

    return source.slice(start, next === -1 ? undefined : next);
};

/**
 * What lets a person through each public procedure, by how it asks, and where the refusal of a client sits. A procedure that asks
 * none of these is a new, unguarded one, and fails here before it can ship.
 */
const GUARDS: ReadonlyArray<{ asks: RegExp; name: string }> = [
    { asks: /require(?:Root)?Action\(ctx, "/, name: "requireAction" },
    { asks: /requirePlatformAdmin\(ctx\)/, name: "requirePlatformAdmin" },
    { asks: /requireBillingAdmin\(ctx\)/, name: "requireBillingAdmin" },
    { asks: /billingReference\(ctx/, name: "billingReference" },
    { asks: /requireWriter\(ctx\)|requireOrganization\(ctx\)/, name: "requireOrganization" },
    { asks: /presenceTenant\(/, name: "presenceTenant" },
    { asks: /isShareUser\(/, name: "share link" },
];

describe("a client reaches a procedure only through the allow-list (plan 027)", () => {
    const generated = generatedProcedures();

    it("every public procedure has a row in the client table, and every row a procedure", () => {
        expect([...generated].sort()).toEqual(Object.keys(PROCEDURES).sort());
    });

    it("the allow-list names the procedures the table marks for a client, and no others", () => {
        expect(clientRows().map(([path]) => dotted(path)).sort()).toEqual([...CLIENT_PROCEDURES].sort());
    });

    for (const path of generated) {
        const [module, fn] = path.split(":") as [string, string];

        it(`${path} asks a guard, and the guard decides about a client`, () => {
            const body = bodyOf(sourceOf(module), fn);

            if (CLIENT_PROCEDURES.includes(dotted(path)) && module === "clients") {
                expect(body, path).toMatch(/requireClientSite\(|requireClientAccess\(|clientRun\(/);

                return;
            }

            if (path === "saas:me") {
                // `me` is told who the caller is and no more: the seat count is the team's, so it is left out for a client.
                expect(body).toContain("isClientRole(orgRole)");

                return;
            }

            expect(GUARDS.some((guard) => guard.asks.test(body)), `${path} asks no guard`).toBe(true);
        });
    }

    it("the guards that are not the matrix refuse a client in their own code", () => {
        // `requireAction` and `requireRootAction` refuse a client for every action in `authorise`; `can` agrees.
        expect(readFileSync(join(__dirname, "../../lunora/authz.ts"), "utf8")).toMatch(/isClientRole\(orgRole\) \|\| !can\(orgRole, action\)/);
        expect(readFileSync(join(__dirname, "../../lunora/saas/index.ts"), "utf8")).toMatch(/const requireOrganization[\s\S]*?isClientRole\(orgRole\)[\s\S]*?not available to a client/);
        expect(readFileSync(join(__dirname, "../../lunora/presence/index.ts"), "utf8")).toMatch(/const presenceTenant[\s\S]*?isClientRole\(orgRole\)[\s\S]*?FORBIDDEN/);
        expect(readFileSync(join(__dirname, "../../lunora/payment/index.ts"), "utf8")).toMatch(/const billingReference[\s\S]*?refuseClient\(identity\.orgRole\)/);
    });

    it("an MCP grant, a personal token and the organisation picker pass no client", () => {
        expect(readFileSync(join(__dirname, "../../lunora/mcp/identity.ts"), "utf8")).toMatch(/isClientRole\(member\?\.role\) \? undefined/);
        expect(readFileSync(join(__dirname, "../../lunora/auth/index.ts"), "utf8")).toMatch(/const isMemberOf[\s\S]*?!isClientRole\(row\.role\)/);
    });
});

describe("the procedures behind clients.manage (plan 034)", () => {
    const generated = generatedProcedures().map((path) => dotted(path));

    it("the list names real procedures, each of which asks the action first", () => {
        for (const procedure of CLIENTS_MANAGE_PROCEDURES) {
            const [module, fn] = procedure.split(".") as [string, string];

            expect(generated, procedure).toContain(procedure);
            expect(bodyOf(sourceOf(module), fn), procedure).toMatch(/requireAction\(ctx, "clients\.manage"\)/);
            // Never on the client's allow-list: a client is refused by the action, and nothing lists these for it.
            expect(CLIENT_PROCEDURES, procedure).not.toContain(procedure);
        }
    });

    it("every procedure that asks clients.manage is on the list", () => {
        const asking = generated.filter((procedure) => {
            const [module, fn] = procedure.split(".") as [string, string];

            return /requireAction\(ctx, "clients\.manage"\)/.test(bodyOf(sourceOf(module), fn));
        });

        expect(asking.sort()).toEqual([...CLIENTS_MANAGE_PROCEDURES].sort());
    });

    it("setting a website's client asks clients.manage on top of the site's own action", () => {
        const source = readFileSync(join(__dirname, "../../lunora/client-records.ts"), "utf8");
        const sitesSource = readFileSync(join(__dirname, "../../lunora/sites.ts"), "utf8");

        expect(bodyOf(source, "resolveSiteClient")).toMatch(/requireAction\(ctx, "clients\.manage"\)/);
        expect(bodyOf(source, "clientsByName")).toMatch(/requireAction\(ctx, "clients\.manage"\)/);
        expect(bodyOf(sitesSource, "createMany")).toContain("clientsByName(ctx");
        expect(bodyOf(sitesSource, "create")).toContain("resolveSiteClient(ctx");
        expect(bodyOf(sitesSource, "update")).toContain("resolveSiteClient(ctx");
    });
});

describe("authorizeShard (the tenant boundary)", () => {
    const userA = { activeOrganizationId: "orgA", userId: "ua" };

    it("lets a user into their own organisation's shard and the root", () => {
        expect(authorizeShard({ identity: userA, shardKey: "orgA" })).toBe(true);
        expect(authorizeShard({ identity: userA, shardKey: "__root__" })).toBe(true);
    });

    it("refuses another organisation's shard", () => {
        expect(authorizeShard({ identity: userA, shardKey: "orgB" })).toBe(false);
    });

    it("refuses anonymous callers everywhere, root included", () => {
        expect(authorizeShard({ identity: null, shardKey: "orgA" })).toBe(false);
        expect(authorizeShard({ identity: null, shardKey: "__root__" })).toBe(false);
        expect(authorizeShard({ identity: {}, shardKey: "__root__" })).toBe(false);
    });

    it("gives a removed member no tenant (the claim is absent)", () => {
        expect(authorizeShard({ identity: { userId: "ua" }, shardKey: "orgA" })).toBe(false);
    });
});

describe("docs/authz-matrix.md", () => {
    it("is the current matrix", async () => {
        const { matrix } = await import("../../scripts/authz-matrix");

        expect(readFileSync(join(__dirname, "../../docs/authz-matrix.md"), "utf8")).toBe(matrix());
    });
});

/* Row-level security, stages 1 and 2: the functions that reach the tables of the stages take their policies from the shared builders. */

/** The text of the declaration that starts at `start`, comments left out: up to the closing line, before the next top-level declaration or comment. */
const bodyAt = (source: string, start: number): string => {
    const lines = source.slice(start).split("\n");
    const end = lines.findIndex((line, index) => index > 0 && /^[^\s}\])]/.test(line) && !line.startsWith("."));

    return lines
        .slice(0, end === -1 ? undefined : end)
        .join("\n")
        .replaceAll(/\/\*[\s\S]*?\*\//g, "")
        .replaceAll(/^\s*\/\/.*$/gm, "");
};

/** Every `export const name = builder` of the app's own modules, with the text of its body. */
const procedureSources = (): { body: string; builder: string; file: string; name: string }[] => {
    const root = join(__dirname, "../../lunora");
    const files: string[] = [];
    const walk = (directory: string): void => {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            // The builders themselves (`lunora/policies`) are not procedures.
            if (entry.name === "_generated" || entry.name === "policies") {
                continue;
            }

            if (entry.isDirectory()) {
                walk(join(directory, entry.name));
            } else if (entry.name.endsWith(".ts")) {
                files.push(join(directory, entry.name));
            }
        }
    };

    walk(root);

    return files.flatMap((path) => {
        const source = readFileSync(path, "utf8");
        const starts = [...source.matchAll(/^export const (\w+) = (query|mutation|action|internalMutation|internalQuery|internalAction|rlsQuery|rlsMutation|rlsInternalQuery|rlsInternalMutation)\b(?=\s*(?:\.|$))/gm)];

        return starts.map((match) => ({
            body: bodyAt(source, match.index!),
            builder: match[2]!,
            file: path.slice(root.length + 1, -3),
            name: match[1]!,
        }));
    });
};

/** The modules of `STAGE_ONE`, as the functions are registered in them. */
const MODULES: Record<string, Record<string, unknown>> = {
    "contact-caps": contactCapsModule,
    "payment/index": paymentModule,
    "presence/index": presenceModule,
    privacy: privacyModule,
    referrals: referralsModule,
    retention: retentionModule,
    "saas/index": saasModule,
    trials: trialsModule,
};

/** The functions of stage 2, as `file.name -> visibility`. */
const listedTwo = new Map(Object.entries(STAGE_TWO).flatMap(([file, names]) => [...names.public.map((name) => [`${file}.${name}`, "public"] as const), ...names.internal.map((name) => [`${file}.${name}`, "internal"] as const)]));

/** The functions of stage 3, as `file.name -> visibility`. */
const listedThree = new Map(Object.entries(STAGE_THREE).flatMap(([file, names]) => [...names.public.map((name) => [`${file}.${name}`, "public"] as const), ...names.internal.map((name) => [`${file}.${name}`, "internal"] as const)]));

describe("row-level security, stage 1: every function that reaches a table of several organisations' rows uses the shared builder", () => {
    const listed = new Map(Object.entries(STAGE_ONE).flatMap(([file, names]) => [...names.public.map((name) => [`${file}.${name}`, "public"] as const), ...names.internal.map((name) => [`${file}.${name}`, "internal"] as const)]));
    const found = procedureSources();

    it("the list has 45 functions, and each one exists", () => {
        expect(listed.size).toBe(45);

        for (const key of listed.keys()) {
            expect(
                found.some((procedure) => `${procedure.file}.${procedure.name}` === key),
                key,
            ).toBe(true);
        }
    });

    for (const [key, visibility] of listed) {
        it(`${key} is a ${visibility} function on the ${visibility === "public" ? "tenant" : "system"} builder`, () => {
            const [file, name] = [key.slice(0, key.lastIndexOf(".")), key.slice(key.lastIndexOf(".") + 1)];
            const procedure = found.find((candidate) => candidate.file === file && candidate.name === name)!;

            expect(procedure.builder, "the builder in the source").toBe(visibility === "public" ? (procedure.builder.includes("utation") ? "rlsMutation" : "rlsQuery") : procedure.builder.includes("utation") ? "rlsInternalMutation" : "rlsInternalQuery");

            // The registered function carries the policy step of its builder: the generated advisor sees `usesRls: false` for a derived builder.
            const registered = MODULES[file] as Record<string, { rls?: { tags: ReadonlyArray<{ policies: unknown }> } } | undefined>;
            const tags = registered[name]?.rls?.tags ?? [];

            expect(tags.map((tag) => tag.policies), key).toEqual([visibility === "public" ? policies.tenant : policies.system]);
        });
    }

    const exempt = new Map(Object.entries(STAGE_ONE_EXEMPT).flatMap(([file, groups]) => groups.flatMap((group) => group.names.map((name) => [`${file}.${name}`, group.reason] as const))));

    it("every procedure exported from the files of the list is on a shared builder or on the exempt list, so a new one that reads a table through a helper is not missed", () => {
        const unlisted = found
            .filter((procedure) => procedure.file in STAGE_ONE && !listed.has(`${procedure.file}.${procedure.name}`) && !listedTwo.has(`${procedure.file}.${procedure.name}`) && !listedThree.has(`${procedure.file}.${procedure.name}`) && !exempt.has(`${procedure.file}.${procedure.name}`))
            .map((procedure) => `${procedure.file}.${procedure.name}`);

        expect(unlisted).toEqual([]);
    });

    it("the exempt list names procedures that exist and take no shared builder", () => {
        for (const key of exempt.keys()) {
            const procedure = found.find((candidate) => `${candidate.file}.${candidate.name}` === key);

            expect(procedure, key).toBeDefined();
            expect(procedure!.builder.startsWith("rls"), key).toBe(false);
        }
    });

    it("the pattern that finds the procedures finds every one the code generator registers, whatever builder it is built from", () => {
        const registered = (path: string): string[] => [...readFileSync(join(__dirname, path), "utf8").matchAll(/__lunoraRef: "([^"]+)"/g)].map((match) => match[1]!);
        const generated = [...registered("../../lunora/_generated/api.ts"), ...registered("../../lunora/_generated/internal.ts")].sort();
        const scanned = found.map((procedure) => `${procedure.file.replace(/\/index$/, "").replaceAll("-", "_")}:${procedure.name}`).sort();

        expect(scanned).toEqual(generated);
    });

    it("no procedure outside the 8 files names a shared table (as a string or as `db.table`)", () => {
        const names = new RegExp(String.raw`["'\`](?:${SHARED_TABLES.join("|")})["'\`]|\bdb\.(?:${SHARED_TABLES.join("|")})\b`);
        const naming = found.filter((procedure) => !(procedure.file in STAGE_ONE) && names.test(procedure.body)).map((procedure) => `${procedure.file}.${procedure.name}`);

        expect(naming).toEqual([]);
    });

    // `lib/organization-known.ts` reads `saas_organizations` for a caller that holds a covered procedure's context: its one user, `contact-caps.adminSet` (a tenant-builder function), is
    // what the policy of the table applies to. A helper outside the 8 files that reads a shared table is the way past the check above, so each one is listed here.
    it("the only module outside the 8 files that reads a shared table is organization-known, and only files of the list import it", () => {
        const lunora = join(__dirname, "../../lunora");
        const files: string[] = [];
        const walk = (directory: string): void => {
            for (const entry of readdirSync(directory, { withFileTypes: true })) {
                if (entry.isDirectory() && !["_generated", "policies"].includes(entry.name)) {
                    walk(join(directory, entry.name));
                } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith("schema.ts")) {
                    files.push(join(directory, entry.name));
                }
            }
        };

        walk(lunora);

        const names = new RegExp(String.raw`["'\`](?:${SHARED_TABLES.join("|")})["'\`]|\bdb\.(?:${SHARED_TABLES.join("|")})\b`);
        const relative = (path: string): string => path.slice(lunora.length + 1, -3);
        const reading = files.map(relative).filter((file) => !(file in STAGE_ONE) && names.test(readFileSync(join(lunora, `${file}.ts`), "utf8").replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/^\s*\/\/.*$/gm, "")));

        expect(reading).toEqual(["lib/organization-known"]);

        const importers = files.map(relative).filter((file) => /organization-known/.test(readFileSync(join(lunora, `${file}.ts`), "utf8")) && file !== "lib/organization-known");

        expect(importers).toEqual(["contact-caps"]);
    });

    it("no function outside the lists of the three stages takes the shared builders", () => {
        const stray = found.filter((procedure) => procedure.builder.startsWith("rls") && !listed.has(`${procedure.file}.${procedure.name}`) && !listedTwo.has(`${procedure.file}.${procedure.name}`) && !listedThree.has(`${procedure.file}.${procedure.name}`)).map((procedure) => `${procedure.file}.${procedure.name}`);

        expect(stray).toEqual([]);
    });
});

/** The modules of `STAGE_TWO`, as the functions are registered in them. */
const STAGE_TWO_MODULES: Record<string, Record<string, unknown>> = {
    activity: activityModule,
    "alert-channels": alertChannelsModule,
    alerts: alertsModule,
    "api-access": apiAccessModule,
    branding: brandingModule,
    changes: changesModule,
    "check-header": checkHeaderModule,
    "client-records": clientRecordsModule,
    clients: clientsModule,
    "data-export": dataExportModule,
    dev: devModule,
    findings: findingsModule,
    inventory: inventoryModule,
    "manual-checks": manualChecksModule,
    "monthly-report": monthlyReportModule,
    referralLink: referralLinkModule,
    "result-mails": resultMailsModule,
    runs: runsModule,
    "site-logins": siteLoginsModule,
    sites: sitesModule,
    statement: statementModule,
    team: teamModule,
    "terms-acceptance": termsAcceptanceModule,
    "contact-caps": contactCapsModule,
    "saas/index": saasModule,
};

/** The `ctx.db` methods that read or write a table, by the table name in their first argument. */
const DB_METHODS = "query|get|insert|insertMany|insertManyUnsafe|patch|patchMany|patchIf|patchWhere|replace|delete|deleteMany|deleteWhere|deleteAll|count|aggregate|groupBy|findMany|findFirst";

/** The module-level constants of the app that hold the name of one of `tables` (`const SAAS_ACTIVITY_TABLE = "saas_activity"`): a table named through one is named all the same. */
const tableConstants = (tables: readonly string[]): string[] => {
    const lunora = join(__dirname, "../../lunora");
    const names = new Set<string>();
    const walk = (directory: string): void => {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            if (entry.isDirectory() && !["_generated", "policies"].includes(entry.name)) {
                walk(join(directory, entry.name));
            } else if (entry.isFile() && entry.name.endsWith(".ts")) {
                for (const match of readFileSync(join(directory, entry.name), "utf8").matchAll(new RegExp(String.raw`\bconst (\w+)(?:: string)? = ["'\`](?:${tables.join("|")})["'\`]`, "g"))) {
                    names.add(match[1]!);
                }
            }
        }
    };

    walk(lunora);

    return [...names];
};

/**
 * Whether `text` reads or writes one of `tables`: a `ctx.db` method with the table's name (or a constant that holds it) as its first argument, or the facade
 * `db.table`. `v.id("sites")`, which names a table in a validator, is not a read.
 */
const tablePatterns = new Map<string, RegExp>();

const callsTable = (text: string, tables: readonly string[]): boolean => {
    const key = tables.join("|");

    if (!tablePatterns.has(key)) {
        const named = [`["'\`](?:${key})["'\`]`, ...tableConstants(tables).map((name) => String.raw`${name}\b`)].join("|");

        tablePatterns.set(key, new RegExp(String.raw`\.(?:${DB_METHODS})\(\s*(?:${named})|\b(?:db|orm)\.(?:${key})\b`));
    }

    return tablePatterns.get(key)!.test(text);
};

describe("row-level security, stage 2: every function that reaches a table of one organisation uses the shared builder", () => {
    const found = procedureSources();
    const exempt = new Map(Object.entries(STAGE_TWO_EXEMPT).flatMap(([file, groups]) => groups.flatMap((group) => group.names.map((name) => [`${file}.${name}`, group.reason] as const))));
    const stageOne = new Set(Object.entries(STAGE_ONE).flatMap(([file, names]) => [...names.public, ...names.internal].map((name) => `${file}.${name}`)));
    const stageOneExempt = new Set(Object.entries(STAGE_ONE_EXEMPT).flatMap(([file, groups]) => groups.flatMap((group) => group.names.map((name) => `${file}.${name}`))));

    it("the list has 144 functions (73 public, 71 internal), and each one exists", () => {
        expect(listedTwo.size).toBe(144);
        expect([...listedTwo.values()].filter((visibility) => visibility === "public")).toHaveLength(73);
        expect([...listedTwo.values()].filter((visibility) => visibility === "internal")).toHaveLength(71);

        for (const key of listedTwo.keys()) {
            expect(found.some((procedure) => `${procedure.file}.${procedure.name}` === key), key).toBe(true);
        }
    });

    it("no function is on the lists of both stages", () => {
        expect([...listedTwo.keys()].filter((key) => stageOne.has(key))).toEqual([]);
    });

    for (const [key, visibility] of listedTwo) {
        it(`${key} is a ${visibility} function on the ${visibility === "public" ? "tenant" : "system"} builder`, () => {
            const [file, name] = [key.slice(0, key.lastIndexOf(".")), key.slice(key.lastIndexOf(".") + 1)];
            const procedure = found.find((candidate) => candidate.file === file && candidate.name === name)!;

            expect(procedure.builder, "the builder in the source").toBe(visibility === "public" ? (procedure.builder.includes("utation") ? "rlsMutation" : "rlsQuery") : procedure.builder.includes("utation") ? "rlsInternalMutation" : "rlsInternalQuery");

            // The registered function carries the policy step of its builder: the generated advisor sees `usesRls: false` for a derived builder.
            const registered = STAGE_TWO_MODULES[file] as Record<string, { rls?: { tags: ReadonlyArray<{ policies: unknown }> } } | undefined>;
            const tags = registered[name]?.rls?.tags ?? [];

            expect(tags.map((tag) => tag.policies), key).toEqual([visibility === "public" ? policies.tenant : policies.system]);
        });
    }

    it("every procedure exported from the files of the list is on a shared builder or on an exempt list, so a new one that reads a table through a helper is not missed", () => {
        const unlisted = found
            .filter((procedure) => procedure.file in STAGE_TWO)
            .map((procedure) => `${procedure.file}.${procedure.name}`)
            .filter((key) => !listedTwo.has(key) && !stageOne.has(key) && !stageOneExempt.has(key) && !exempt.has(key));

        expect(unlisted).toEqual([]);
    });

    it("the exempt list names procedures that exist, take no shared builder, and are actions or touch none of the tables", () => {
        for (const key of exempt.keys()) {
            const procedure = found.find((candidate) => `${candidate.file}.${candidate.name}` === key);

            expect(procedure, key).toBeDefined();
            expect(procedure!.builder.startsWith("rls"), key).toBe(false);
            expect(callsTable(procedure!.body, ORGANIZATION_TABLES), `${key} names a table of one organisation`).toBe(false);
        }
    });

    it("no procedure outside the files of the two stages names a table of one organisation in a read or a write", () => {
        const outside = found.filter((procedure) => !(procedure.file in STAGE_ONE) && !(procedure.file in STAGE_TWO) && callsTable(procedure.body, ORGANIZATION_TABLES)).map((procedure) => `${procedure.file}.${procedure.name}`);

        expect(outside).toEqual([]);
    });

    // A procedure file outside the lists can reach the tables through a helper it imports. The helpers that name one are listed here by what they
    // import: `authz` (`requireClientSite` reads `client_contacts`, `orgPlan` reads `org_settings`) is imported by five files whose procedures are all
    // actions, which have no `ctx.db` and reach rows only through the covered internal functions.
    it("a procedure file outside the lists reaches a table of one organisation only through helpers, and then holds only actions", () => {
        const lunora = join(__dirname, "../../lunora");
        const files = new Map<string, string>();
        const walk = (directory: string): void => {
            for (const entry of readdirSync(directory, { withFileTypes: true })) {
                if (entry.isDirectory() && !["_generated", "policies"].includes(entry.name)) {
                    walk(join(directory, entry.name));
                } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith("schema.ts")) {
                    const path = join(directory, entry.name);

                    files.set(path.slice(lunora.length + 1, -3), readFileSync(path, "utf8").replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/^\s*\/\/.*$/gm, ""));
                }
            }
        };

        walk(lunora);

        const readers = new Set([...files].filter(([, text]) => callsTable(text, ORGANIZATION_TABLES)).map(([file]) => file));
        const importsOf = (file: string): string[] =>
            [...files.get(file)!.matchAll(/from "(\.[^"]+)"/g)]
                .map((match) => join(file, "..", match[1]!.replace(/\.js$/, "")))
                .flatMap((path) => [path, `${path}/index`])
                .filter((path) => files.has(path));
        const reached = (file: string): string[] => {
            const seen = new Set<string>();
            const queue = [file];

            while (queue.length > 0) {
                for (const next of importsOf(queue.pop()!)) {
                    if (!seen.has(next)) {
                        seen.add(next);
                        queue.push(next);
                    }
                }
            }

            return [...seen].filter((candidate) => readers.has(candidate)).sort();
        };
        const outside = [...new Set(found.map((procedure) => procedure.file))].filter((file) => !(file in STAGE_ONE) && !(file in STAGE_TWO));
        const reaching = outside.filter((file) => reached(file).length > 0).sort();

        expect(reaching).toEqual(["api-keys", "assignees", "assistants", "sharing", "tokens", "verification"]);

        for (const file of reaching) {
            expect(found.filter((procedure) => procedure.file === file && !/ction$/.test(procedure.builder)).map((procedure) => procedure.name), `${file} holds a function with a ctx.db`).toEqual([]);
        }

        // `assistants` answers totals to the platform admin and asks for that role, not for an action in an organisation.
        for (const file of reaching.filter((candidate) => candidate !== "assistants")) {
            expect(reached(file), file).toEqual(expect.arrayContaining(["authz"]));
        }

        expect(readFileSync(join(__dirname, "../../lunora/assistants.ts"), "utf8")).toContain("await requirePlatformAdmin(ctx);");
    });

    // A client's rows are separated by the guard, not by the policy: `sites`, `runs`, `run_reports` and `finding_states` are open to a client over the whole shard
    // (a policy-level filter needs a relation to `client_contacts`, which fails through `query().withIndex()`, see rls-relations.test.ts). So this is what keeps
    // one client from another's websites, and a new public function must not slip past it.
    it("a public function that does not refuse a client asks a client guard, and those are the client procedures", () => {
        const refusesClient = /require(?:Root)?Action\(ctx, "|requireOrganization\(|requireWriter\(|isShareUser\(/;
        const asksClientGuard = /requireClientSite\(|requireClientAccess\(|requireClient\(|clientRun\(/;
        const publicOnes = found.filter((procedure) => listedTwo.get(`${procedure.file}.${procedure.name}`) === "public");
        const unguarded = publicOnes.filter((procedure) => !refusesClient.test(procedure.body) && !asksClientGuard.test(procedure.body)).map((procedure) => `${procedure.file}.${procedure.name}`);

        expect(unguarded, "a public function that reaches the tables with no guard that decides about a client").toEqual([]);

        const clientFunctions = publicOnes.filter((procedure) => !refusesClient.test(procedure.body) && asksClientGuard.test(procedure.body)).map((procedure) => `${procedure.file}.${procedure.name}`);
        const clientProcedures = CLIENT_PROCEDURES.filter((procedure) => listedTwo.has(procedure));

        expect(clientFunctions.sort()).toEqual([...clientProcedures].sort());
    });

    it("the tables of stage 2 are the tables the policies name", () => {
        expect([...ORGANIZATION_TABLES].sort()).toEqual([...new Set(policies.system.map((policy) => policy.table as string))].filter((table) => !(SHARED_TABLES as readonly string[]).includes(table) && !(ROOT_TABLES as readonly string[]).includes(table)).sort());
    });
});

/** The modules of `STAGE_THREE`, as the functions are registered in them. */
const STAGE_THREE_MODULES: Record<string, Record<string, unknown>> = {
    abuse: abuseModule,
    "billing-notices": billingNoticesModule,
    metrics: metricsModule,
    "payment/index": paymentModule,
    "public-checks": publicChecksModule,
    seats: seatsModule,
};

/** Every table a policy list names. */
const PROTECTED_TABLES = [...SHARED_TABLES, ...ORGANIZATION_TABLES, ...ROOT_TABLES];

describe("row-level security, stage 3: every function that reaches a root table uses the shared builder", () => {
    const found = procedureSources();
    const stageOne = new Set(Object.entries(STAGE_ONE).flatMap(([file, names]) => [...names.public, ...names.internal].map((name) => `${file}.${name}`)));
    const stageOneExempt = new Set(Object.entries(STAGE_ONE_EXEMPT).flatMap(([file, groups]) => groups.flatMap((group) => group.names.map((name) => `${file}.${name}`))));

    it("the list has 23 functions (1 public, 22 internal), each one exists, and none is on the list of an earlier stage", () => {
        expect(listedThree.size).toBe(23);
        expect([...listedThree.values()].filter((visibility) => visibility === "public")).toHaveLength(1);
        expect([...listedThree.values()].filter((visibility) => visibility === "internal")).toHaveLength(22);

        for (const key of listedThree.keys()) {
            expect(found.some((procedure) => `${procedure.file}.${procedure.name}` === key), key).toBe(true);
            expect(stageOne.has(key) || listedTwo.has(key), `${key} is on an earlier list`).toBe(false);
        }
    });

    for (const [key, visibility] of listedThree) {
        it(`${key} is a ${visibility} function on the ${visibility === "public" ? "tenant" : "system"} builder`, () => {
            const [file, name] = [key.slice(0, key.lastIndexOf(".")), key.slice(key.lastIndexOf(".") + 1)];
            const procedure = found.find((candidate) => candidate.file === file && candidate.name === name)!;

            expect(procedure.builder, "the builder in the source").toBe(visibility === "public" ? (procedure.builder.includes("utation") ? "rlsMutation" : "rlsQuery") : procedure.builder.includes("utation") ? "rlsInternalMutation" : "rlsInternalQuery");

            const registered = STAGE_THREE_MODULES[file] as Record<string, { rls?: { tags: ReadonlyArray<{ policies: unknown }> } } | undefined>;

            expect((registered[name]?.rls?.tags ?? []).map((tag) => tag.policies), key).toEqual([visibility === "public" ? policies.tenant : policies.system]);
        });
    }

    it("every procedure exported from the files of the list is on a list of the three stages or on an exempt list", () => {
        const unlisted = found
            .filter((procedure) => procedure.file in STAGE_THREE)
            .map((procedure) => `${procedure.file}.${procedure.name}`)
            .filter((key) => !listedThree.has(key) && !listedTwo.has(key) && !stageOne.has(key) && !stageOneExempt.has(key));

        expect(unlisted).toEqual([]);
    });

    it("no procedure outside the files of the three stages names a root table in a read or a write", () => {
        const outside = found.filter((procedure) => !(procedure.file in STAGE_ONE) && !(procedure.file in STAGE_TWO) && !(procedure.file in STAGE_THREE) && callsTable(procedure.body, ROOT_TABLES)).map((procedure) => `${procedure.file}.${procedure.name}`);

        expect(outside).toEqual([]);
    });

    // A helper that reads a root table would let a procedure of another file reach it with whatever step that procedure has. None does: the tables are named in the files below only,
    // which are the files of the lists (`trials` and `referrals` are stage 1's). A new file that names one fails here and has to be put on a list.
    it("the only files that read a root table are the files of the lists", () => {
        const lunora = join(__dirname, "../../lunora");
        const readers: string[] = [];
        const walk = (directory: string): void => {
            for (const entry of readdirSync(directory, { withFileTypes: true })) {
                if (entry.isDirectory() && !["_generated", "policies"].includes(entry.name)) {
                    walk(join(directory, entry.name));
                } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith("schema.ts")) {
                    const text = readFileSync(join(directory, entry.name), "utf8").replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/^\s*\/\/.*$/gm, "");

                    if (callsTable(text, ROOT_TABLES)) {
                        readers.push(join(directory, entry.name).slice(lunora.length + 1, -3));
                    }
                }
            }
        };

        walk(lunora);

        expect(readers.sort()).toEqual(["abuse", "billing-notices", "metrics", "payment/index", "public-checks", "referrals", "seats", "trials"]);
    });

    // The tenant list is what a public function runs under. A root table in it is a table a public function may touch: the one, `daily_counters`, is the platform admin's read.
    it("names one root table in the tenant policies, for a read only, and no public function names another", () => {
        const named = policies.tenant.filter((policy) => (ROOT_TABLES as readonly string[]).includes(policy.table as string)).map((policy) => `${String(policy.table)}:${String(policy.on)}`);

        expect(named).toEqual(["daily_counters:read"]);

        const naming = found
            .filter((procedure) => /^rls(?:Query|Mutation)$/.test(procedure.builder) && callsTable(procedure.body, ROOT_TABLES.filter((table) => table !== "daily_counters")))
            .map((procedure) => `${procedure.file}.${procedure.name}`);

        expect(naming).toEqual([]);
    });

    it("every table of the schema is governed by a system policy or is `.public()`, and the only public one is the rate limiter's", () => {
        const tables = (schema as unknown as { tables: Record<string, { isPublic?: boolean }> }).tables;
        const governed = new Set(policies.system.map((policy) => policy.table as string));

        expect(Object.entries(tables).filter(([, table]) => table.isPublic === true).map(([name]) => name)).toEqual(["ratelimit_buckets"]);
        expect(Object.keys(tables).filter((name) => !governed.has(name) && tables[name]!.isPublic !== true)).toEqual([]);
        expect([...governed].filter((name) => !(name in tables))).toEqual([]);
        // A table is named once across the three lists.
        expect(new Set(PROTECTED_TABLES).size).toBe(PROTECTED_TABLES.length);
    });
});

describe("row-level security, coverage of the generated procedure list", () => {
    type Generated = { exportName: string; file: string; kind: string; visibility: string };

    const generated = (JSON.parse(readFileSync(join(__dirname, "../../lunora/_generated/advisor-procedures.json"), "utf8")) as { procedures: Generated[] }).procedures;
    const registryKey = (procedure: Generated): string => `${procedure.file.replace(/\/index$/, "").replaceAll("-", "_")}:${procedure.exportName}`;
    const found = procedureSources();
    const sourceOf = (procedure: Generated) => found.find((candidate) => candidate.file === procedure.file && candidate.name === procedure.exportName);
    const stepOf = (procedure: Generated): unknown[] => ((LUNORA_FUNCTIONS[registryKey(procedure)] as unknown as { rls?: { tags: ReadonlyArray<{ policies: unknown }> } }).rls?.tags ?? []).map((tag) => tag.policies);

    it("names every registered function, and the sources hold no procedure the generator did not see", () => {
        expect(generated.map(registryKey).sort()).toEqual(Object.keys(LUNORA_FUNCTIONS).sort());
        expect(generated.map((procedure) => `${procedure.file}.${procedure.exportName}`).sort()).toEqual(found.map((procedure) => `${procedure.file}.${procedure.name}`).sort());
    });

    it("gives every query and mutation the policy step of its visibility (the tenant list for a public one, the system list for an internal one), but the listed few", () => {
        const wrong = generated
            .filter((procedure) => procedure.kind !== "action" && !(`${procedure.file}.${procedure.exportName}` in NO_STEP))
            .filter((procedure) => {
                const steps = stepOf(procedure);

                return steps.length !== 1 || steps[0] !== (procedure.visibility === "public" ? policies.tenant : policies.system);
            })
            .map((procedure) => `${procedure.file}.${procedure.exportName} (${procedure.visibility} ${procedure.kind})`);

        expect(wrong).toEqual([]);
    });

    it("lists as having no step only procedures that exist, are no actions, have none, and name no table a policy covers", () => {
        for (const key of Object.keys(NO_STEP)) {
            const procedure = generated.find((candidate) => `${candidate.file}.${candidate.exportName}` === key);

            expect(procedure, key).toBeDefined();
            expect(procedure!.kind, key).not.toBe("action");
            expect(stepOf(procedure!), key).toEqual([]);
            expect(callsTable(sourceOf(procedure!)!.body, PROTECTED_TABLES), `${key} names a protected table`).toBe(false);
        }
    });

    // An action carries no step: it has a `ctx.db` by type, which under `.rls("required")` refuses every protected table. The actions here read and write rows only through
    // the internal functions they call (covered above) and, for the payment store, through `ctx.payments`, whose package unwraps the guard.
    it("keeps every action off the protected tables: none carries a step or names one", () => {
        const actions = generated.filter((procedure) => procedure.kind === "action");

        expect(actions.length).toBeGreaterThan(0);

        for (const procedure of actions) {
            const key = `${procedure.file}.${procedure.exportName}`;

            expect(stepOf(procedure), key).toEqual([]);
            expect(callsTable(sourceOf(procedure)!.body, PROTECTED_TABLES), `${key} names a protected table`).toBe(false);
            expect(/\bctx\.db\b/.test(sourceOf(procedure)!.body), `${key} uses ctx.db`).toBe(false);
        }
    });

    it("is not vacuous: a function built on a plain builder is seen as having no step", async () => {
        const { internalMutation } = await import("#lunora/_generated/server.js");
        const plain = internalMutation.mutation(async () => null) as unknown as { rls?: { tags: unknown[] } };

        expect(plain.rls?.tags ?? []).toEqual([]);
    });
});
