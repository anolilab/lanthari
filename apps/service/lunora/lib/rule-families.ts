/**
 * Rules that share one lookup or one handshake, and that therefore cannot be told apart when it fails. A family has one rule that says "not tested" for the whole family
 * (the others stay silent so that one gap is one line in the report). A finding of any member must not be closed as fixed by a check that left the family untested, or the
 * silent members would close without having been judged.
 */
const FAMILIES: ReadonlyArray<ReadonlySet<string>> = [
    // The MTA-STS and TLS-RPT records of a domain with mail.
    new Set(["technical-mta-sts-missing", "technical-mta-sts-ok", "technical-tls-rpt-missing"]),
    // The DS records of the domain and the algorithms they name.
    new Set(["technical-dnssec-algorithm-legacy", "technical-dnssec-algorithms", "technical-dnssec-missing", "technical-dnssec-ok"]),
    // The files for agents: see `AGENT_RULES`.
    new Set(["ai-agent-file-invalid", "ai-agent-file-secret", "ai-agent-files-disagree", "ai-agent-interfaces", "ai-skill-digest-mismatch"]),
    // The files and the reservation of rights a verified site shows AI assistants: the probe of the three requests (`ai-llms-txt` carries its "not tested" row) and the two rules that read the reservation
    // file with the robots.txt and the start page. A check that could not judge one of them leaves the others, which share its facts, unjudged too.
    new Set(["ai-llms-txt", "ai-markdown-answer", "ai-rights-contradiction", "ai-rights-signals"]),
    // What the start page's handshake shows: the protocol version, the key exchange group and the certificate chain.
    new Set([
        "technical-certificate-algorithm-weak",
        "technical-certificate-algorithms",
        "technical-pq-key-exchange-missing",
        "technical-pq-key-exchange-ok",
        "technical-tls-modern",
        "technical-tls13-not-offered",
    ]),
];

/** The families that a "not applicable" row about missing facts (`rulesWithoutFacts`) holds open: the key exchange group alone, without the version and certificate rules that were judged. */
const FACT_FAMILIES: ReadonlyArray<ReadonlySet<string>> = [new Set(["technical-pq-key-exchange-missing", "technical-pq-key-exchange-ok"])];

/**
 * A finding of the key left of the arrow is a result of a check that did not judge the rule on the right: under TLS 1.2 there is no key exchange group to judge, so a check that
 * found the server on TLS 1.2 says nothing about an earlier finding on the group.
 */
const SUPERSEDES: Readonly<Record<string, ReadonlyArray<string>>> = { "technical-tls13-not-offered": ["technical-pq-key-exchange-missing"] };

/**
 * A "not tested" row of the key left of the arrow also says that the rules on the right were not judged. A failed MX lookup is said once, by the SPF rule, when the imprint does not
 * settle whether the domain has mail, and the MTA-STS and TLS-RPT rules are silent for a domain whose mail exchangers are unknown, so that row holds their findings open. (The same
 * row for a failed SPF lookup holds them open too, which keeps an open finding a little longer than needed and never closes one that was not judged.)
 */
const ALSO_UNJUDGED: Readonly<Record<string, ReadonlyArray<string>>> = {
    // `ai-agent-file-secret` reads the llms.txt and the reservation file as well as the files for agents: their rows are on `ai-llms-txt` and `ai-rights-signals`, so a request of theirs that was not judged holds the secrets open.
    "ai-llms-txt": ["ai-agent-file-secret"],
    "ai-rights-signals": ["ai-agent-file-secret"],
    "technical-spf-missing": ["technical-mta-sts-missing", "technical-mta-sts-ok", "technical-tls-rpt-missing"],
};

/**
 * The reason codes of a "not applicable" row that says a rule was silent because the facts it needs were missing, not because they were fine: the handshake named no key exchange
 * group, or the checker's ClientHello did not offer the hybrid group. Such a row is no gap (it must not make every run partial), but it holds the family's findings open.
 */
const MISSING_FACTS_REASONS: ReadonlySet<string> = new Set(["group-unknown", "hybrid-not-offered"]);

/** The rules whose "not applicable" row says the facts they need were missing (`MISSING_FACTS_REASONS`). */
const rulesWithoutFacts = (rows: ReadonlyArray<{ reasonCode?: string | null; ruleId: string; state?: string }>): string[] =>
    rows.filter((row) => row.state === "not-applicable" && typeof row.reasonCode === "string" && MISSING_FACTS_REASONS.has(row.reasonCode)).map((row) => row.ruleId);

/** The rules a check did not judge although it reports no "not tested" row for them: the other members of a family with a gap, and the rules a finding of this check supersedes. */
const unjudgedSiblings = (notTested: Iterable<string>, found: Iterable<string>, withoutFacts: Iterable<string> = []): Set<string> => {
    const gaps = new Set(notTested);
    const lacking = new Set(withoutFacts);
    const blocked = new Set<string>();

    for (const family of FAMILIES) {
        if ([...family].some((ruleId) => gaps.has(ruleId))) {
            for (const ruleId of family) {
                blocked.add(ruleId);
            }
        }
    }

    for (const ruleId of gaps) {
        for (const unjudged of ALSO_UNJUDGED[ruleId] ?? []) {
            blocked.add(unjudged);
        }
    }

    for (const family of FACT_FAMILIES) {
        if ([...family].some((ruleId) => lacking.has(ruleId))) {
            for (const ruleId of family) {
                blocked.add(ruleId);
            }
        }
    }

    for (const ruleId of found) {
        for (const superseded of SUPERSEDES[ruleId] ?? []) {
            blocked.add(superseded);
        }
    }

    return blocked;
};

/**
 * The rules about the files for agents (`ai-agent-interfaces` carries their one "not tested" row). They share the requests of one probe, so a check that could not judge one of them judged none of them, and a
 * check whose probe did not run at all (the row of `ai-llms-txt` without an address) judged none either.
 */
const AGENT_RULES: ReadonlyArray<string> = ["ai-agent-file-invalid", "ai-agent-file-secret", "ai-agent-files-disagree", "ai-agent-interfaces", "ai-skill-digest-mismatch"];

/** The paths of the two files that are asked for only when the check recognised a shop: a finding about one stays open in a check that did not ask (`shopFilesNotAsked`). */
const SHOP_FILE_PATHS: ReadonlyArray<string> = ["/.well-known/acp.json", "/.well-known/ucp"];

/** The rules of the group `ai`, as the engine names them (a test compares them with its registry). */
const AI_RULES: ReadonlySet<string> = new Set([
    ...AGENT_RULES,
    // Not in a family: the visit under the crawlers' names is made now and then, and a check that makes none, or shows no row of it, judged nothing it could settle (it has no finding to settle).
    "ai-crawler-visit",
    "ai-llms-txt",
    "ai-markdown-answer",
    "ai-page-not-quotable",
    "ai-rights-contradiction",
    "ai-rights-signals",
    "ai-text-needs-script",
]);

/**
 * The rules of the group `ai` that a report says nothing of: a check of a verified site always has a row of the group (a finding, an observation that is fine or a "not tested"), so a report with none
 * did not run it (an engine of before the group, a rolled-back image). Its silence proves no earlier finding fixed and no earlier state verified, so all of the group's rules count as not judged.
 */
const aiRulesNotRun = (report: { fine?: unknown; findings: ReadonlyArray<{ ruleId: string }>; notTested: ReadonlyArray<{ ruleId: string }> }): ReadonlySet<string> => {
    const fine = Array.isArray(report.fine) ? (report.fine as { ruleId?: unknown }[]) : [];
    const hasRow = [...report.findings, ...report.notTested].some((row) => AI_RULES.has(row.ruleId)) || fine.some((row) => typeof row.ruleId === "string" && AI_RULES.has(row.ruleId));

    if (!hasRow) {
        return AI_RULES;
    }

    // An engine that has the group but not the rules about the files for agents (a rolled-back image of the version before) has no row of `ai-agent-interfaces`, which a check that judged them always has when
    // the probe ran, as an observation or a "not tested". Its silence closes no finding of those rules. A check whose probe did not run has the row of `ai-llms-txt`, which `agentRulesNotJudged` reads.
    const hasAgentRow = [...report.findings, ...report.notTested].some((row) => row.ruleId === "ai-agent-interfaces") || fine.some((row) => (row as { ruleId?: unknown }).ruleId === "ai-agent-interfaces");

    return hasAgentRow ? new Set() : new Set(AGENT_RULES);
};

/** The rules about the files for agents that a check did not judge because its probe did not run: the "not tested" row of `ai-llms-txt` that names no address is the probe as a whole (a row for one address names it). */
const agentRulesNotJudged = (notTested: ReadonlyArray<{ addresses?: string[]; ruleId: string; state?: string }>): ReadonlyArray<string> =>
    notTested.some((row) => row.ruleId === "ai-llms-txt" && row.state !== "not-applicable" && (row.addresses === undefined || row.addresses.length === 0)) ? AGENT_RULES : [];

/** Whether a check did not ask for the files of the two commerce protocols because it did not recognise a shop (the "not applicable" row of `ai-agent-interfaces`): a finding about either file is not proven gone by it. */
const shopFilesNotAsked = (notTested: ReadonlyArray<{ reasonCode?: string | null; ruleId: string; state?: string }>): boolean =>
    notTested.some((row) => row.ruleId === "ai-agent-interfaces" && row.state === "not-applicable" && row.reasonCode === "shop-files-not-asked");

/** The keys of the earlier findings of the rules about the files for agents that are about a shop file (key `ruleId|address`). */
const shopFileKeys = (before: ReadonlyArray<{ key: string; ruleId: string }>): string[] =>
    before.filter((finding) => AGENT_RULES.includes(finding.ruleId) && SHOP_FILE_PATHS.some((path) => finding.key.endsWith(path))).map((finding) => finding.key);

export { agentRulesNotJudged, AI_RULES, aiRulesNotRun, rulesWithoutFacts, shopFileKeys, shopFilesNotAsked, unjudgedSiblings };
