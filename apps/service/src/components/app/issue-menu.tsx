import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@lunora/react";
import { useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import { useCopied } from "~/lib/clipboard";
import { findingElementId } from "~/lib/finding-id";
import { issueMenuLabel } from "~/lib/intl/messages";
import { Button } from "~/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "~/components/ui/dropdown-menu";
import { anchorOf } from "../../../lunora/lib/findings";
import { isIssueTarget, issueDocument, issueMarkdown, issueUrl } from "../../../lunora/lib/issue";
import type { IssueFinding, IssueTarget } from "../../../lunora/lib/issue";
import { readReport } from "../../../lunora/lib/report";
import type { ReportFinding } from "../../../lunora/lib/report";
import { useMe } from "./me-context";
import { useOrgData } from "./org-data";
import { asRunId } from "~/lib/ids";

/** A finding of the report as the issue says it. */
const toIssue = (finding: ReportFinding): IssueFinding => ({
    basis: (finding.basis ?? []).map((entry) => [entry.reference, entry.url].filter((part) => typeof part === "string" && part !== "").join(" ")).filter((text) => text !== ""),
    observation: finding.observation,
    pages: Array.isArray(finding["urls"]) ? (finding["urls"] as unknown[]).filter((url): url is string => typeof url === "string").slice(0, 10) : [],
    recommendation: finding.recommendation,
    title: finding.title,
    verify: finding.fix?.verify,
});

/** How long "Kopiert" stays on the menu entry. */
const COPIED_MS = 3000;

/**
 * "Als Aufgabe": a finding as an issue for the site's tracker. Copy it as Markdown, or open the tracker's "new issue" page
 * prefilled. Nothing is sent from here: the browser opens the page and the person submits it there. On a list without the
 * finding's text, the report is read when the menu opens, so the click that follows has what it needs.
 */
export const IssueMenu = ({ anchor, finding, runId, siteId, title }: { anchor: string; finding?: ReportFinding; runId: string; siteId: string; title: string }): ReactNode => {
    const { i18n } = useLingui();
    const { organizationId } = useMe();
    const { sites } = useOrgData();
    const site = sites.find((entry) => String(entry.site._id) === siteId)?.site;
    const target: IssueTarget | undefined = isIssueTarget(site?.issueTarget) ? site.issueTarget : undefined;
    const [open, setOpen] = useState(false);
    const [copied, copyIssue] = useCopied(COPIED_MS);
    const stored = useQuery(api.runs.get, open && finding === undefined ? { runId: asRunId(runId) } : "skip", { onError: () => undefined, shardKey: organizationId });
    const found = finding ?? (stored?.report ? readReport(stored.report)?.findings.find((entry) => anchorOf(entry) === anchor) : undefined);
    const locale = i18n.locale === "en" ? "en" : "de";
    const reportUrl = `${globalThis.location.origin}/sites/${siteId}/runs/${runId}#${findingElementId(anchor)}`;
    const issue = found ? toIssue(found) : undefined;

    const copy = (): void => {
        if (!issue) {
            return;
        }

        void copyIssue(issueDocument(issue, { locale, reportUrl, siteName: site?.name ?? "" }));
    };

    const openTracker = (): void => {
        if (!issue || !target) {
            return;
        }

        const url = issueUrl(target, issue.title, issueMarkdown(issue, { locale, reportUrl, siteName: site?.name ?? "" }), { locale, reportUrl });

        window.open(url, "_blank", "noopener,noreferrer");
    };

    return (
        <div className="flex items-center gap-2 print:hidden">
            <DropdownMenu onOpenChange={setOpen}>
                <DropdownMenuTrigger render={<Button aria-label={issueMenuLabel(i18n, title)} size="sm" variant="outline" />}>
                    <Trans>Als Aufgabe</Trans>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-52">
                    <DropdownMenuItem className="min-h-11 px-3" disabled={!issue} onClick={copy}>
                        <Trans>Als Markdown kopieren</Trans>
                    </DropdownMenuItem>
                    {target?.kind === "github" ? (
                        <DropdownMenuItem className="min-h-11 px-3" disabled={!issue} onClick={openTracker}>
                            <Trans>In GitHub öffnen</Trans>
                        </DropdownMenuItem>
                    ) : undefined}
                    {target?.kind === "gitlab" ? (
                        <DropdownMenuItem className="min-h-11 px-3" disabled={!issue} onClick={openTracker}>
                            <Trans>In GitLab öffnen</Trans>
                        </DropdownMenuItem>
                    ) : undefined}
                    {target === undefined ? (
                        <p className="max-w-64 px-3 py-2 text-caption text-muted-foreground">
                            <Trans>Ein Ziel (GitHub oder GitLab) legen Admins in den Einstellungen der Website fest.</Trans>
                        </p>
                    ) : undefined}
                </DropdownMenuContent>
            </DropdownMenu>
            <span aria-live="polite" className="text-caption text-muted-foreground">
                {copied ? <Trans>Kopiert</Trans> : ""}
            </span>
        </div>
    );
};
