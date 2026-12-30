import { describe, expect, it } from "vitest";

import { isShareUser, makeToken, readToken, shareIdentity } from "../../lunora/lib/share-token";
import { readReport } from "../../lunora/lib/report";
import { report } from "../support/report";

describe("share tokens", () => {
    const now = 1_800_000_000_000;

    it("reads what it made, until it expires", async () => {
        const token = await makeToken("secret", "org1", "run1", now + 1000);

        expect(await readToken("secret", token, now)).toEqual({ organizationId: "org1", runId: "run1" });
        expect(await readToken("secret", token, now + 1001)).toBeUndefined();
    });

    it("refuses another secret, a tampered payload, a swapped signature and junk", async () => {
        const token = await makeToken("secret", "org1", "run1", now + 1000);
        const other = await makeToken("secret", "org2", "run1", now + 1000);
        const [payload] = token.split(".");
        const [, otherSignature] = other.split(".");

        expect(await readToken("other", token, now)).toBeUndefined();
        expect(await readToken("secret", `${payload}.${otherSignature}`, now)).toBeUndefined();
        expect(await readToken("secret", `${token}.x`, now)).toBeUndefined();
        expect(await readToken("secret", "", now)).toBeUndefined();
        expect(await readToken("secret", "a.b", now)).toBeUndefined();
        expect(await readToken("", token, now)).toBeUndefined();
    });
});

describe("report view", () => {
    it("groups findings by group, most serious first, and keeps what was not tested", () => {
        const view = readReport(JSON.stringify(report({ findings: [{ observation: "a", ruleId: "a", severity: "low" }, { observation: "b", ruleId: "b", severity: "high" }], notTested: 2 })));

        expect(view?.findings.map((finding) => finding.ruleId)).toEqual(["b", "a"]);
        expect(view?.notTested).toHaveLength(2);
        expect(view?.groups).toHaveLength(1);
    });

    it("counts rules that do not apply apart from real gaps", () => {
        const view = readReport(JSON.stringify(report({ notApplicable: 4, notTested: 1 })));

        expect(view).toMatchObject({ notApplicable: 4 });
        expect(view?.notTested).toHaveLength(1);
    });

    it("refuses what is not a report", () => {
        expect(readReport("not json")).toBeUndefined();
        expect(readReport("{}")).toBeUndefined();
    });
});

describe("share identity", () => {
    const now = 1_800_000_000_000;
    const request = (token?: string) => new Request("https://app.example/_lunora/rpc", { headers: token ? { "x-share-token": token } : {} });

    it("a valid token is a pseudo user in one organisation with a role no matrix lists", async () => {
        const token = await makeToken("secret", "org1", "run1", now + 1000);
        const identity = await shareIdentity("secret", request(token), now);

        expect(identity).toEqual({ activeOrganizationId: "org1", orgRole: "share", userId: "share:run1" });
        expect(isShareUser(identity?.userId)).toBe(true);
        expect(isShareUser("u1")).toBe(false);
    });

    it("no header, an expired or a forged token is no identity at all", async () => {
        const token = await makeToken("secret", "org1", "run1", now + 1000);

        expect(await shareIdentity("secret", request(), now)).toBeUndefined();
        expect(await shareIdentity("secret", request(token), now + 2000)).toBeUndefined();
        expect(await shareIdentity("other", request(token), now)).toBeUndefined();
    });

    it("the role matrix grants the share role nothing", async () => {
        const { can, PERMISSIONS } = await import("../../lunora/lib/permissions");

        for (const action of Object.keys(PERMISSIONS)) {
            expect(can("share", action as never), action).toBe(false);
        }
    });
});
