/** Every rule has to report its bad examples and stay quiet on its good ones. */
import { strict as assert } from "node:assert";
import { test } from "node:test";

import { alreadyThere, compareWithBaseline, countFindings, memoryTree, mergeBaselines, runRules } from "./engine.mjs";
import rules from "./rules.mjs";

/** An example is the text of the file at `path`, or `[files, links]` for a rule that compares files. */
const cases = {
    "agents-md-without-claude-link": {
        bad: [[{ "apps/web/AGENTS.md": "# Web" }], [{ "apps/web/AGENTS.md": "# Web", "apps/web/CLAUDE.md": "a copy" }]],
        good: [[{ "apps/web/AGENTS.md": "# Web" }, { "apps/web/CLAUDE.md": "AGENTS.md" }], [{ ".agents/skills/x/AGENTS.md": "# Skill" }]],
    },
    "cached-rejection": {
        bad: [
            `let p; const get = (reset) => { if (reset) p = undefined; p ??= import("x"); return p.catch((error) => { throw error; }); };`,
            `let p; const get = () => { p ??= import("x").catch((error) => { throw error; }); return p; };`,
            `let p; const get = () => { p ??= import("x"); return p.catch((error) => { console.error(error); throw error; }); };`,
            `let p; const get = () => { p ??= import("x").then((m) => m.make()); return p; };`,
            `let opened; const get = async () => { opened ??= openHost(ctx); return await opened; };`,
        ],
        good: [
            `let p; const get = () => { p ??= import("x").catch(() => undefined); return p; };`,
            `let p; const get = async () => { p ??= await import("x"); return p; };`,
            `let p; const get = () => { p ??= import("x").catch((error) => { p = undefined; throw error; }); return p; };`,
            `let p; const get = async () => { p ??= import("x"); try { return await p; } catch (error) { p = undefined; throw error; } };`,
        ],
        path: "src/a/b.ts",
    },
    "detached-jsdoc": {
        bad: [
            `import a from "a";\n/** What f does. */\n/** What g does. */\nconst g = 1;`,
            `import a from "a";\n/** What f does. */\nexport { a };`,
            `import a from "a";\n/**\n * What f does.\n * @returns the count\n */\nconst LIMIT = 5;`,
        ],
        good: [
            `import a from "a";\n/** What g does. */\nconst g = 1;`,
            `import a from "a";\n/** @typedef {import("b").B} B */\n/** @typedef {import("b").C} C */\n`,
            `import a from "a";\n/** A section. */\n\n/** What g does. */\nconst g = 1;`,
            `import a from "a";\n/**\n * What f does.\n * @returns the count\n */\nconst f = memoize(() => 5);`,
        ],
        path: "src/a/b.ts",
    },
    "engine-global-fetch": {
        bad: [`const response = await fetch(url);`, `const response = await globalThis.fetch(url, { redirect: "manual" });`],
        good: [`const response = await fetcher.get(url);`, `const lookup = (fetcher = fetch) => fetcher;`, `const options = { ...fetch, deadlineMs: 5 };`],
        path: "src/lib/site-check/a.server.ts",
    },
    "error-without-status": {
        bad: [`throw new LunoraError("INVALID_ARGUMENT", "Unknown tool");`],
        good: [
            `throw new LunoraError("BAD_REQUEST", "Unknown tool");`,
            `throw new LunoraError("PLAN_LIMIT", "Not in this plan", { status: 402 });`,
            `controller.abort(new LunoraError("TIMEOUT", "Too slow"));`,
        ],
        path: "apps/service/lunora/b.ts",
    },
    "live-region-mounted-with-message": {
        bad: [
            `const A = () => <div>{done && <p role="status">{done}</p>}</div>;`,
            `const A = () => <div>{done === undefined ? undefined : <p aria-live="polite">{done}</p>}</div>;`,
            `const A = () => <div>{saved ? <span aria-live="polite">Saved.</span> : null}</div>;`,
        ],
        good: [
            `const A = () => <p role="status">{done ?? null}</p>;`,
            `const A = () => <div>{error && <p role="alert">{error}</p>}</div>;`,
            `const A = () => <div>{saved ? <span aria-live="polite">Saved.</span> : <span aria-live="polite">Not saved.</span>}</div>;`,
            `const A = () => <div>{open && <p>{note}</p>}</div>;`,
        ],
        path: "apps/service/src/a.tsx",
    },
    "pipe-to-quiet-grep": {
        bad: [
            `run: |\n    if git diff --name-only "$BASE" | grep -qE '\\.rs$'; then echo rust; fi`,
            `run: |\n    cargo tree -p core \\\n        | grep -q keyring`,
            `run: git diff "$BASE" -- pnpm-lock.yaml | grep -q x`,
            `"run": "find . | grep -q x"`,
        ],
        good: [`run: |\n    changed=$(git diff --name-only "$BASE")\n    grep -q x <<<"$changed"`, `run: printf '%s' "$changed" | grep -q x`],
        path: ".github/workflows/a.yml",
    },
    "private-plan-path": {
        bad: ["// See team/plans/lanthari/agent.md", "// It is in the plans-repo checkout"],
        good: ["// See the plan for the agent.", "// See docs/plans/lanthari-agent.md"],
        path: "src/a/b.ts",
    },
    "raw-control-character": {
        bad: [`const separator = "a\u0000b";`],
        good: [`const separator = "a\\u0000b";\r\n\tconst tab = 1;`],
        path: "src/a/b.ts",
    },
    "real-delay-in-test": {
        bad: [`await new Promise((resolve) => { setTimeout(resolve, 50); });`, `await sleep(200);`],
        good: [`await new Promise((resolve) => { setTimeout(resolve, 0); });`, `vi.useFakeTimers(); await sleep(200);`, `await job.settled;`],
        path: "src/a/b.test.ts",
    },
    "unpinned-base-image-or-install": {
        bad: [
            [{ "Dockerfile.engine": "FROM node:24-slim\nRUN true" }],
            [{ "Dockerfile.engine": "ARG IMAGE=node:24-slim\nFROM ${IMAGE} AS build" }],
            [{ ".github/workflows/a.yml": "run: pip install requests" }],
            [{ ".github/workflows/a.yml": "run: pip3 install -U twine==5 requests" }],
        ],
        good: [
            [{ "Dockerfile.engine": "ARG IMAGE=node:24-slim@sha256:abc\nFROM ${IMAGE} AS build\nFROM build AS last\nFROM scratch" }],
            [{ ".github/workflows/a.yml": "run: pip install requests==2.32.3 -r requirements.txt" }],
            [{ ".github/workflows/a.yml": "run: pnpm install --frozen-lockfile" }],
        ],
        path: "Dockerfile.engine",
    },
    "test-timestamp-with-loose-bound": {
        bad: [
            `expect(row.createdAt).toBeGreaterThan(0);`,
            `expect((await invite()).expiresAt).toBeGreaterThan(1);`,
            `const before = Date.now(); run(); expect(stamp.removedAt).toBeGreaterThanOrEqual(before);`,
        ],
        good: [
            `expect(row.createdAt).toBe(NOW);`,
            `expect(rows.length).toBeGreaterThan(0);`,
            `expect(datagrams).toBeGreaterThan(0);`,
            `expect(row.createdAt).toBeGreaterThan(NOW);`,
        ],
        path: "src/a/b.test.ts",
    },
    "test-accepts-any-rejection": {
        bad: [`await expect(run()).rejects.toThrow();`, `const result = await run().then(() => "ok", () => "refused");`],
        good: [
            `await expect(run()).rejects.toThrow(/not allowed/);`,
            `await expect(run()).rejects.toMatchObject({ code: "FORBIDDEN" });`,
            `await run().then(() => "ok", (error) => error.code);`,
        ],
        path: "src/a/b.test.ts",
    },
};

const find = (id, path, example) => {
    const tree = typeof example === "string" ? memoryTree({ [path]: example }) : memoryTree(...example);

    return runRules(
        rules.filter((rule) => rule.id === id),
        tree,
    );
};

for (const { id } of rules) {
    test(id, () => {
        assert.ok(cases[id], "a rule needs examples");

        const { bad, good, path } = cases[id];

        for (const example of bad) {
            assert.notEqual(find(id, path, example).length, 0, `not reported: ${JSON.stringify(example)}`);
        }

        for (const example of good) {
            assert.deepEqual(find(id, path, example), [], `reported: ${JSON.stringify(example)}`);
        }
    });
}

test("a disable comment needs the rule and a reason", () => {
    const id = "detached-jsdoc";
    const { path } = cases[id];
    const source = (comment) => `import a from "a";\n${comment}\n/** One. */\n/** Two. */\nconst b = 1;`;

    assert.equal(find(id, path, source("// repo-rule-disable-next-line detached-jsdoc -- kept for the example")).length, 0);
    assert.equal(find(id, path, source("// repo-rule-disable-next-line detached-jsdoc")).length, 1);
    assert.equal(find(id, path, source('const help = "// repo-rule-disable-next-line detached-jsdoc -- not a comment";')).length, 1);
    assert.equal(find(id, path, source("// repo-rule-disable-next-line cached-rejection -- kept for the example")).length, 1);
});

test("the baseline allows what a file had, and no more", () => {
    const findings = [1, 2].map((line) => {
        return { line, message: "", path: "a.ts", rule: "r" };
    });

    assert.deepEqual(countFindings(findings), { r: { "a.ts": 2 } });
    assert.equal(compareWithBaseline(findings, { r: { "a.ts": 2 } }).excess.length, 0);
    assert.equal(compareWithBaseline(findings, { r: { "a.ts": 1 } }).excess.length, 2);
    assert.equal(compareWithBaseline(findings, {}).excess.length, 2);
    assert.deepEqual(compareWithBaseline([], { r: { "a.ts": 2 } }).lower, ["r a.ts"]);
});

test("a branch answers only for the findings it adds itself", () => {
    const caught = "await expect(run()).rejects.toThrow();\n";
    const path = "apps/service/tests/unit/b.test.ts";
    const other = "apps/service/tests/unit/c.test.ts";
    const target = memoryTree({ [path]: caught });
    const excessOf = (files) => {
        const findings = runRules(rules, memoryTree(files));
        const { excess } = compareWithBaseline(findings, {});

        return compareWithBaseline(findings, mergeBaselines({}, alreadyThere(rules, target, excess))).excess.map((finding) => finding.path);
    };

    assert.deepEqual(excessOf({ [path]: caught }), []);
    assert.deepEqual(excessOf({ [path]: caught + caught }), [path, path]);
    assert.deepEqual(excessOf({ [other]: caught, [path]: caught }), [other]);
});

test("a file the parser cannot read stops the check", () => {
    assert.throws(() => find("detached-jsdoc", cases["detached-jsdoc"].path, "const = ;"));
});

test("every private path in a file is reported", () => {
    assert.equal(find("private-plan-path", "docs/a.md", "team/plans/lanthari/one.md\nteam/plans/lanthari/two.md").length, 2);
});
