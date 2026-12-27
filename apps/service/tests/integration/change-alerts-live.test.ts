import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { describe, expect, it } from "vitest";

import { BASE, createOrganization, LIVE_TARGET, rpc, signIn, stackUp } from "./harness";

const BROWSERS = [process.env["CHROMIUM_PATH"], "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].filter(
    (path): path is string => typeof path === "string" && path !== "",
);
const executablePath = BROWSERS.find((path) => existsSync(path));

const up = await stackUp();

interface ChangeList {
    allowed: boolean;
    changes: { kind: string; url: string }[];
    watched: { pages: number; texts: number };
}

describe.skipIf(!up || LIVE_TARGET === "")("change alerts: dev server → scheduler → real engine → stored facts", () => {
    it("the first check records what it read of the pages and finds no change; the second check of the same site finds none either", async () => {
        const owner = await signIn("it-live-changes@example.com", "Live Changes");
        const organizationId = await createOrganization(owner, "Live Änderungen");
        const seeded = await rpc(owner, "dev:seedDemo", { sites: [{ address: LIVE_TARGET, name: "Live target", reports: [], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const list = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
        const siteId = list.value?.sites[0]?.site._id as string;

        const waitForRun = async (count: number): Promise<void> => {
            for (let attempt = 0; attempt < 90; attempt += 1) {
                const runs = await rpc<{ state: string }[]>(owner, "runs:list", { siteId }, organizationId);

                if ((runs.value?.filter((run) => run.state !== "running").length ?? 0) >= count) {
                    return;
                }

                await new Promise((resolve) => setTimeout(resolve, 2000));
            }

            throw new Error("run did not finish");
        };
        const changes = async (): Promise<ChangeList> => (await rpc<ChangeList>(owner, "changes:list", { siteId }, organizationId)).value as ChangeList;

        expect((await rpc(owner, "runs:start", { siteId }, organizationId)).ok).toBe(true);
        await waitForRun(1);

        // The first check is the baseline: the facts of the pages it read are kept, the privacy policy and the imprint with them, and nothing is a change.
        const first = await changes();

        expect(first.allowed).toBe(true);
        expect(first.changes).toStrictEqual([]);
        expect(first.watched.pages).toBeGreaterThan(0);
        expect(first.watched.texts).toBe(2);

        expect((await rpc(owner, "runs:start", { siteId }, organizationId)).ok).toBe(true);
        await waitForRun(2);

        // The second check read the same pages again (the start page, the navigation, the legal pages are read every time) and found them as they were.
        const second = await changes();

        expect(second.changes).toStrictEqual([]);
        expect(second.watched.pages).toBeGreaterThanOrEqual(first.watched.pages);
        expect(second.watched.texts).toBe(2);

        // The tab renders for the owner in a real browser, says what is compared and that nothing changed, and shows the settings.
        expect(executablePath, `no Chrome or Chromium found; set CHROMIUM_PATH (looked at ${BROWSERS.join(", ")})`).toBeDefined();

        const browser = await chromium.launch({ executablePath, headless: true });

        try {
            const context = await browser.newContext();

            await context.addCookies(
                owner.cookie.split("; ").map((pair) => {
                    const [name = "", ...value] = pair.split("=");

                    return { name, url: BASE, value: value.join("=") };
                }),
            );

            const page = await context.newPage();
            const errors: string[] = [];

            page.on("pageerror", (error) => errors.push(String(error)));
            await page.goto(`${BASE}/sites/${siteId}/changes`, { waitUntil: "load" });
            await page.getByRole("heading", { name: "Geänderte Seiten" }).waitFor({ timeout: 30_000 });
            await page.getByText(`Verglichen werden ${second.watched.pages} Seiten und 2 Texte`).waitFor({ timeout: 30_000 });
            await page.getByRole("heading", { name: "Was gemeldet wird" }).waitFor({ timeout: 30_000 });
            await page.getByLabel("Zeilen, die nicht zählen").waitFor({ timeout: 30_000 });

            expect(errors).toStrictEqual([]);
        } finally {
            await browser.close();
        }
    }, 360_000);
});
