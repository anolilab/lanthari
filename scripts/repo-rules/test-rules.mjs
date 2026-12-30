/** Rules for what a test asserts. */
import { isNumber, memberName } from "./ast.mjs";
import { isTest } from "./general-rules.mjs";

const STAMP = /(?:At|Time|stamp|Ms|now)$/u;
const CLOCK_READING = /^(?:before|start|started|startedAt|t0|beforeMs)$/u;

/** The text of the expression a matcher is called on: `expect(x.createdAt).toBeGreaterThan(…)` gives `x.createdAt`. */
const subjectOf = (call, file) => {
    const expectCall = call.callee.object;

    return expectCall.type === "CallExpression" ? (expectCall.arguments[0] ? file.textOf(expectCall.arguments[0]) : "") : "";
};

export const timestampWithLooseBound = {
    enter: (node, _parents, file) => {
        if (node.type !== "CallExpression" || !/^toBeGreaterThan(?:OrEqual)?$/u.test(memberName(node.callee) ?? "") || node.arguments.length !== 1) {
            return;
        }

        const [bound] = node.arguments;
        const subject = subjectOf(node, file).replaceAll(/[\s?!]/gu, "");
        const name = subject.split(".").at(-1) ?? "";

        if (isNumber(bound) && bound.value <= 1000 && STAMP.test(name)) {
            file.report(
                node,
                "A stamped time is only checked to be above a small number, so any later time passes. Inject the clock and assert the exact value.",
            );
        } else if (bound.type === "Identifier" && CLOCK_READING.test(bound.name) && /(?:At|Time|stamp|Ms)$/u.test(name)) {
            file.report(
                node,
                "A stamped time is only compared with a clock reading taken before the call, so a stamp of the wrong second passes. Inject the clock and assert the exact value.",
            );
        }
    },
    files: isTest,
    id: "test-timestamp-with-loose-bound",
    message: "A stamped time is only checked to be above a floor.",
    needs: "toBeGreaterThan",
};
