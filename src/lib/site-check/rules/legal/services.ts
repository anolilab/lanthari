import type { ServiceEntry } from "@/lib/site-check/legal/hosts";
import { SERVICES, servicesSeen } from "@/lib/site-check/legal/hosts";
import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasWord } from "@/lib/site-check/legal/keywords";
import { truncateQuote } from "@/lib/site-check/message";
import type { ReadPage } from "@/lib/site-check/rules/legal/shared";
import { fine, found, isResult, notFound, notRun, readPageOfKind } from "@/lib/site-check/rules/legal/shared";
import type { RuleResult } from "@/lib/site-check/types";

/**
 * The privacy policy against the hosts a browser measured. A service counts as named when the policy text holds one of
 * its names or one of its hosts. The comparison says what a text search found; a service that loads only after a click,
 * or a policy that names a tool by another word, gives a difference that is not a mistake of the site.
 *
 * Some words stand for more than the service ("Facebook" in a sentence about a profile on the network). Those are the
 * entry's `looseNames`: they count as naming the service where its host was seen, which is the question "does the policy
 * mention it at all". They do not count where the policy is read for services the browser did not see (`namedNotSeen`):
 * a policy that says "Facebook" there does not claim to use the tracking pixel.
 */

type Table = ReadonlyArray<ServiceEntry>;

const isNamed = (text: string, entry: ServiceEntry): boolean => hasWord(text, [...entry.policyNames, ...(entry.looseNames ?? []), ...entry.hosts]);

/** True when the text names the service in a way that says the site uses it, not only the platform it belongs to. */
const isNamedAsUsed = (text: string, entry: ServiceEntry): boolean => hasWord(text, [...entry.policyNames, ...entry.hosts]);

const list = (entries: ServiceEntry[]): string => truncateQuote(entries.map((entry) => entry.name).join(", "));

/** Reads the policy and the measured hosts, or returns the result that says why they cannot be compared. */
const compared = (input: LegalInput, table: Table): RuleResult | { page: ReadPage; seen: ServiceEntry[] } => {
    if (input.hosts === undefined) {
        return notRun("not-tested", input.hostsReason ?? "browser-unavailable");
    }

    const page = readPageOfKind(input, "privacy");

    return isResult(page) ? page : { page, seen: servicesSeen(input.hosts, table) };
};

/** Services seen on the page that the policy does not name, of one confidence. */
const notNamed =
    (confidence: ServiceEntry["confidence"], table: Table = SERVICES) =>
    (input: LegalInput): RuleResult[] => {
        const read = compared(input, table);

        if ("state" in read) {
            return [read];
        }

        const missing = read.seen.filter((entry) => entry.confidence === confidence && !isNamed(read.page.text, entry));

        return missing.length > 0 ? [notFound({ count: missing.length, services: list(missing), url: read.page.url })] : [];
    };

/** Services the policy names whose hosts the browser did not see. */
const namedNotSeen =
    (table: Table = SERVICES) =>
    (input: LegalInput): RuleResult[] => {
        const read = compared(input, table);

        if ("state" in read) {
            return [read];
        }

        const seen = new Set(read.seen);
        const unseen = table.filter((entry) => !seen.has(entry) && isNamedAsUsed(read.page.text, entry));

        return unseen.length > 0 ? [found({ count: unseen.length, services: list(unseen), url: read.page.url })] : [];
    };

/** Every service seen is named, and at least one was seen. */
const allNamed =
    (table: Table = SERVICES) =>
    (input: LegalInput): RuleResult[] => {
        const read = compared(input, table);

        if ("state" in read) {
            return [];
        }

        const isEveryOneNamed = read.seen.length > 0 && read.seen.every((entry) => isNamed(read.page.text, entry));

        return isEveryOneNamed ? [fine({ count: read.seen.length, services: list(read.seen), url: read.page.url })] : [];
    };

export { allNamed, namedNotSeen, notNamed };
