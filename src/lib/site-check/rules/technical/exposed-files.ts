import type { HttpScan, NotRunReason, ProbedPath, ProbeKind } from "@/lib/site-check/http-types";
import { notTestedResult } from "@/lib/site-check/scan/scan";
import type { RuleResult } from "@/lib/site-check/types";

/**
 * What the exposed-files rules and the security.txt rules share: the probe's verdicts (`scan.exposedFiles`) and how a rule that finds nothing says why. The probe runs only in a
 * check of a verified domain; a scan without it (the free check) is "not tested" with the reason `not-verified`, and a probe that could not run says why. One rule of each
 * family carries that "not tested" row, so a check that did not probe shows two rows and not nine.
 */

/** The probe's entries of these kinds, or the result a rule that carries the "not tested" row gives for a probe that did not run. */
type Entries = { entries: ProbedPath[]; origin: string } | { gap: RuleResult };

const entriesOf = (scan: HttpScan, kinds: ReadonlyArray<ProbeKind>, carriesGap: boolean): Entries | undefined => {
    const probe = scan.exposedFiles;

    if (probe === undefined || "reason" in probe) {
        return carriesGap ? { gap: notTestedResult([scan.origin], probe === undefined ? "not-verified" : probe.reason) } : undefined;
    }

    return { entries: probe.entries.filter((entry) => kinds.includes(entry.kind)), origin: probe.origin };
};

/** The address a path was asked for, which is all a finding names of it. */
const urlOf = (origin: string, path: string): string => `${origin}${path}`;

/**
 * "Not tested" for the addresses that could not be judged. The row names them (`addresses`, one on each line, which the report carries as a list) so that the service keeps what an
 * earlier check found about exactly those addresses and closes the rest.
 */
const untestedResult = (addresses: string[], reason: NotRunReason): RuleResult => {
    return { state: "not-tested", values: { addresses: addresses.join("\n"), count: addresses.length, reason, url: addresses[0] ?? "" } };
};

/**
 * The results of a rule about exposed files of one kind: a finding for each path whose first bytes matched. The rule that carries the "not tested" row of the family (`carriesGap`) adds one for
 * the paths of any kind of the family that could not be judged, so a refused or limited request never reads as a clean one.
 */
const exposedResults = (scan: HttpScan, kinds: ReadonlyArray<ProbeKind>, carriesGap: boolean): RuleResult[] => {
    const read = entriesOf(scan, kinds, carriesGap);

    if (read === undefined) {
        return [];
    }

    if ("gap" in read) {
        return [read.gap];
    }

    const found = read.entries
        .filter((entry) => entry.outcome === "found")
        .map((entry): RuleResult => ({ state: "found", values: { url: urlOf(read.origin, entry.path) } }));

    if (!carriesGap) {
        return found;
    }

    const untested =
        scan.exposedFiles !== undefined && "entries" in scan.exposedFiles
            ? scan.exposedFiles.entries.filter((entry) => entry.kind !== "security-txt" && entry.outcome === "not-tested")
            : [];
    // One row for each reason (a challenge page on one path and a rate limit on another), each naming its own addresses.
    const reasons = [...new Set(untested.map((entry) => entry.reason ?? "unknown"))];

    return [
        ...found,
        ...reasons.map((reason) =>
            untestedResult(
                untested.filter((entry) => (entry.reason ?? "unknown") === reason).map((entry) => urlOf(read.origin, entry.path)),
                reason,
            ),
        ),
    ];
};

/** What the security.txt probe found: the file with its facts, no file at both locations, or an answer that leaves it open. */
type SecurityTxt =
    | { entry: ProbedPath; origin: string; state: "found" }
    | { origin: string; reason: NonNullable<ProbedPath["reason"]> | "unknown"; state: "not-tested" }
    | { origin: string; state: "absent" };

const securityTxtOf = (scan: HttpScan, carriesGap: boolean): SecurityTxt | { gap: RuleResult } | undefined => {
    const read = entriesOf(scan, ["security-txt"], carriesGap);

    if (read === undefined || "gap" in read) {
        return read;
    }

    const found = read.entries.find((entry) => entry.outcome === "found");

    if (found !== undefined) {
        return { entry: found, origin: read.origin, state: "found" };
    }

    const open = read.entries.find((entry) => entry.outcome !== "absent");

    return open === undefined && read.entries.length > 0
        ? { origin: read.origin, state: "absent" }
        : { origin: read.origin, reason: open?.reason ?? "unknown", state: "not-tested" };
};

export { exposedResults, securityTxtOf, untestedResult, urlOf };
