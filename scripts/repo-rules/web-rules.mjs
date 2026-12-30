/** Rules for the React screens under `apps/`. */
// `lunora/*-ui/` are copies of registry packages; a change belongs upstream.
const isScreen = (path) =>
    /^apps\/.+\.tsx$/u.test(path) &&
    !/(?:^|\/)(?:_generated|node_modules|tests?|__tests__|[\w-]+-ui)\//u.test(path) &&
    !/\.(?:test|spec|stories)\.tsx$/u.test(path);

const attribute = (opening, name) => opening.attributes.find((entry) => entry.type === "JSXAttribute" && entry.name.name === name);
const textOf = (entry) => {
    const value = entry?.value;

    return value?.type === "Literal"
        ? value.value
        : value?.type === "JSXExpressionContainer" && value.expression.type === "Literal"
          ? value.expression.value
          : undefined;
};

/** `role="status"` or an `aria-live` element that is only mounted together with its message. role="alert" is announced on insertion, so it is not asked for. */
export const liveRegionMountedWithMessage = {
    enter: (node, parents, file) => {
        if (node.type !== "JSXElement") {
            return;
        }

        const { openingElement } = node;
        const live = attribute(openingElement, "aria-live");

        if (textOf(attribute(openingElement, "role")) !== "status" && !live) {
            return;
        }

        // An alert is announced when it is inserted, so it needs no region that was there before.
        if (textOf(live) === "off" || textOf(attribute(openingElement, "role")) === "alert") {
            return;
        }

        const parent = parents.at(-1);
        const inExpression = parents.at(-2)?.type === "JSXExpressionContainer";
        const and = parent?.type === "LogicalExpression" && parent.operator === "&&" && parent.right === node;
        const branches = parent?.type === "ConditionalExpression" ? [parent.consequent, parent.alternate] : [];
        const either =
            branches.includes(node) &&
            branches.some((branch) => (branch.type === "Literal" && branch.value === null) || (branch.type === "Identifier" && branch.name === "undefined"));

        if (inExpression && (and || either)) {
            file.report(node);
        }
    },
    files: isScreen,
    id: "live-region-mounted-with-message",
    message:
        'A status region that mounts together with its first message is not announced. Keep it mounted and put the message inside: <p role="status">{error ?? null}</p>.',
};
