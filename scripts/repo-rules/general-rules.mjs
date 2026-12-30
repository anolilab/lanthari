/** Rules that do not depend on one part of the product: source, tests, workflows and agent docs. */
import { calleeName, contains, enclosingFunction, isCall, isFunction, isNumber, memberName, unwrap } from "./ast.mjs";

const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const NOT_OURS = /(?:^|\/)(?:_generated|__fixtures__|dist|fixtures|node_modules|public|vendor)\/|^(?:\.agents|\.claude|plans)\/|\.gen\.|\.d\.ts$/u;
const TEST = /(?:^|\/)__tests__\/|\.(?:spec|test)\.[cm]?[jt]sx?$/u;

export const isSource = (path) => CODE.test(path) && !NOT_OURS.test(path) && !TEST.test(path);
export const isTest = (path) => CODE.test(path) && !NOT_OURS.test(path) && TEST.test(path);

const isDocument = (comment) => comment.type === "Block" && /^\*(?!\*)/u.test(comment.value);
// `@typedef`, `@callback` and `@import` declare something on their own.
const STANDS_ALONE = /@(?:callback|copyright|file|fileoverview|import|license|module|packageDocumentation|satisfies|type|typedef)\b|-environment\b/u;

/** What a `const` or a type can not have: these tags belong to a function that moved away from its comment. */
const takesNoArguments = (node) => {
    if (node.type === "TSInterfaceDeclaration" || node.type === "TSTypeAliasDeclaration") {
        return true;
    }

    // A call can return a function (`memoize(() => …)`), so only plain values count.
    return (
        node.type === "VariableDeclaration" &&
        node.declarations.every(({ init }) => init && ["ArrayExpression", "Literal", "ObjectExpression", "TemplateLiteral"].includes(unwrap(init).type))
    );
};

export const detachedJsdoc = {
    check: (file) => {
        const documents = file.comments.filter((comment) => isDocument(comment) && !STANDS_ALONE.test(comment.value));

        for (const comment of documents) {
            const gap = /^\s*/u.exec(file.text.slice(comment.end))[0];
            const next = file.text.slice(comment.end + gap.length);

            // A blank line makes it a section or file comment, not the doc of what follows.
            if (gap.split("\n").length === 2 && file.text.lastIndexOf("\n", comment.start) !== -1 && /^(?:\/\*\*(?![*/])|\}|export\s*[*{])/u.test(next)) {
                file.report(comment);
            }
        }

        for (const statement of file.program.body) {
            const node = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;

            if (!node || !takesNoArguments(node)) {
                continue;
            }

            const above = documents.find((comment) => comment.end <= statement.start && file.text.slice(comment.end, statement.start).trim() === "");

            if (above && /@(?:param|returns?|throws|yields)\b/u.test(above.value)) {
                file.report(above);
            }
        }
    },
    files: (path) => isSource(path),
    id: "detached-jsdoc",
    message: "This JSDoc block is not directly above the declaration it describes. Move it there, or delete it.",
};

const FIXED_DELAY =
    "A fixed real-time wait is flaky on a loaded runner and slow everywhere else. Await the promise or event the code settles, or advance fake timers.";

export const realDelayInTest = {
    enter: (node, parents, file) => {
        if (!isCall(node) || file.text.includes("useFakeTimers")) {
            return;
        }

        const name = calleeName(node);
        const inPromise = parents.some((parent) => parent.type === "NewExpression" && parent.callee.name === "Promise");
        const delay =
            name === "setTimeout" && inPromise
                ? node.arguments[1]
                : /^(?:delay|pause|sleep|wait)$/u.test(name ?? "") && node.callee.type === "Identifier" && node.arguments[0];

        if (isNumber(delay) && delay.value >= 10) {
            file.report(node);
        }
    },
    // Live and integration suites wait for a real service.
    files: (path) => isTest(path) && !/(?:^|\/)(?:e2e|integration)\/|-live\./u.test(path),
    id: "real-delay-in-test",
    message: FIXED_DELAY,
};

export const anyRejection = {
    enter: (node, _parents, file) => {
        if (!isCall(node)) {
            return;
        }

        const name = memberName(node.callee);
        const [, onRejected] = node.arguments;
        const bareMatcher =
            /^(?:toBeDefined|toThrow|toThrowError)$/u.test(name ?? "") && node.arguments.length === 0 && memberName(node.callee.object) === "rejects";
        const mapsAll = name === "then" && isFunction(onRejected) && onRejected.params.length === 0 && unwrap(onRejected.body)?.type === "Literal";

        if (bareMatcher || mapsAll) {
            file.report(node);
        }
    },
    files: isTest,
    id: "test-accepts-any-rejection",
    message: "This passes for every error, also for an unrelated crash. Assert the code or the message: toMatchObject({ code }) or toThrow(/text/).",
};

/** What a chain such as `import("x").then(…).catch(…)` starts with, and the functions in it that run on a rejection. */
const chainOf = (node) => {
    const handlers = [];
    let current = unwrap(node);

    while (isCall(current) && ["catch", "finally", "then"].includes(memberName(current.callee))) {
        const handler = current.arguments[memberName(current.callee) === "then" ? 1 : 0];

        if (handler && memberName(current.callee) !== "finally") {
            handlers.push(handler);
        }

        current = unwrap(current.callee.object);
    }

    return { handlers, source: current };
};

const throws = (node) => contains(node, (child) => child.type === "ThrowStatement");

export const cachedRejection = {
    enter: (node, parents, file) => {
        if (node.type !== "AssignmentExpression" || !["=", "??=", "||="].includes(node.operator)) {
            return;
        }

        // `p ??= await import(…)` stores the module, so nothing is kept when the import fails.
        if (node.right.type === "AwaitExpression") {
            return;
        }

        const { handlers, source } = chainOf(node.right);
        const opensOnce =
            node.operator === "??=" &&
            isCall(source) &&
            /^(?:connect|init|load|open)/u.test(calleeName(source) ?? "") &&
            /cached|loading|memo|open|pending|promise/iu.test(file.textOf(node.left));

        if (source?.type !== "ImportExpression" && !opensOnce) {
            return;
        }

        const variable = file.textOf(node.left);
        const clears = (scope) =>
            contains(
                scope,
                (child) =>
                    child.type === "AssignmentExpression" &&
                    file.textOf(child.left) === variable &&
                    (child.right.name === "undefined" || (child.right.type === "Literal" && child.right.value === null)),
            );

        // A handler that answers with a fallback keeps no rejection; one that throws again has to clear the variable.
        if (handlers.some((handler) => clears(handler) || !throws(handler))) {
            return;
        }

        const owner = enclosingFunction(parents);
        const clearsOnFailure = (child) =>
            (child.type === "CatchClause" && clears(child)) ||
            (isCall(child) && memberName(child.callee) === "catch" && child.arguments.some((argument) => clears(argument)));

        if (owner && contains(owner, clearsOnFailure)) {
            return;
        }

        file.report(node);
    },
    files: isSource,
    id: "cached-rejection",
    message:
        "When this import or open fails once, the rejected promise is kept and every later call fails too. Clear the variable in a `.catch` and throw again.",
};

export const rawControlCharacter = {
    check: (file) => {
        // Tab, line feed and carriage return are fine.
        for (const match of file.text.matchAll(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/gu)) {
            file.report(match.index);
        }
    },
    files: (path) => /\.(?:[cm]?[jt]sx?|css|json|mdx?|rs|sh|toml|ya?ml)$/u.test(path) && !NOT_OURS.test(path),
    id: "raw-control-character",
    message: "The file holds a raw control character, which editors and diffs hide or drop. Write it as an escape, such as \\u0000.",
};

// These can print more than a pipe buffer holds.
const LONG_OUTPUT =
    /(?:^|[|;&(!]\s*|\b(?:if|then)\s+)(?:git\s+(?:diff|grep|log|ls-files|ls-tree|rev-list|show)|cargo\s+(?:metadata|tree)|find|gh|curl|pnpm\s+(?:list|ls|why)|npm\s+(?:list|ls)|tar\s+-?t|unzip\s+-l|jq)\b[^|]*\|\s*grep\s+(?:-[A-Za-z]*[qm]|--quiet|--max-count)/u;

export const pipeToQuietGrep = {
    check: (file) => {
        let offset = 0;

        for (const line of file.text.replaceAll("\\\n", "  ").split("\n")) {
            if (LONG_OUTPUT.test(line.trim().replace(/^(?:- )?"?run"?:\s*["']?/u, "")) && !line.trim().startsWith("#")) {
                file.report(offset);
            }

            offset += line.length + 1;
        }
    },
    files: (path) => /^\.github\/.*\.(?:sh|ya?ml)$/u.test(path),
    id: "pipe-to-quiet-grep",
    message:
        '`grep -q` stops at the first match and the command before it dies on a closed pipe, which fails the step under pipefail. Store the output first: out=$(…); grep -q x <<<"$out".',
};

/** `project` is this repository's folder in the private plans repository. */
export const privatePlanPath = (project) => {
    const pattern = new RegExp(String.raw`(?<![\w./-])[\w-]+/plans/${project}/|\bplans-repo\b`, "gu");

    return {
        check: (file) => {
            for (const match of file.text.matchAll(pattern)) {
                file.report(match.index);
            }
        },
        files: (path) =>
            /\.(?:[cm]?[jt]sx?|css|html|json|mdx?|rs|sh|toml|txt|ya?ml)$/u.test(path) && !/^scripts\/repo-rules\//u.test(path) && !NOT_OURS.test(path),
        id: "private-plan-path",
        message: "This path points into a private repository that readers cannot open. Describe the plan in words, or link public docs.",
    };
};

export const agentsWithoutClaudeLink = {
    id: "agents-md-without-claude-link",
    message: "",
    tree: (tree, report) => {
        for (const path of tree.files.filter((file) => /(?:^|\/)AGENTS\.md$/u.test(file) && !/(?:^|\/)\.[a-z]+\/|\/(?:references|skills)\//u.test(file))) {
            const sibling = path.replace(/AGENTS\.md$/u, "CLAUDE.md");

            if (tree.linkTarget(sibling) !== "AGENTS.md") {
                report(
                    path,
                    1,
                    `Claude Code reads CLAUDE.md, not AGENTS.md. Run \`ln -s AGENTS.md CLAUDE.md\` in this folder${tree.files.includes(sibling) ? ", in place of the copy" : ""}.`,
                );
            }
        }
    },
};

const ENGINE_FETCH = /^src\/(?:lib\/(?:public-url|site-check)|server)\//u;

/** A call of the global `fetch`, which follows redirects and does not ask whether a host is public. The engine reaches other people's sites through its own fetcher. */
export const engineGlobalFetch = {
    enter: (node, _parents, file) => {
        if (!isCall(node)) {
            return;
        }

        const callee = unwrap(node.callee);

        if ((callee.type === "Identifier" && callee.name === "fetch") || (memberName(callee) === "fetch" && callee.object.name === "globalThis")) {
            file.report(node);
        }
    },
    files: (path) => isSource(path) && ENGINE_FETCH.test(path) && !/(?:^|\/)fetch\.server\.ts$/u.test(path),
    id: "engine-global-fetch",
    message:
        "The global fetch follows redirects and reaches private and link-local addresses. Go through the engine's fetcher (`createFetcher`), which checks every hop.",
    needs: "fetch",
};
