import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import a11yBestPractice from "@/lib/site-check/rules/a11y/best-practice";
import a11yClosedRegions from "@/lib/site-check/rules/a11y/closed-regions";
import a11yCoverage from "@/lib/site-check/rules/a11y/coverage";
import a11yDocumentNotTested from "@/lib/site-check/rules/a11y/document-not-tested";
import a11yInfoPageAuthority from "@/lib/site-check/rules/a11y/info-page-authority";
import a11yInfoPageAxe from "@/lib/site-check/rules/a11y/info-page-axe";
import a11yInfoPageBarriers from "@/lib/site-check/rules/a11y/info-page-barriers";
import a11yInfoPageEnforcement from "@/lib/site-check/rules/a11y/info-page-enforcement";
import a11yInfoPageFeedback from "@/lib/site-check/rules/a11y/info-page-feedback";
import a11yInfoPageLinks from "@/lib/site-check/rules/a11y/info-page-links";
import a11yInfoPageMissing from "@/lib/site-check/rules/a11y/info-page-missing";
import a11yInfoPageOk from "@/lib/site-check/rules/a11y/info-page-ok";
import a11yInfoPageRequirements from "@/lib/site-check/rules/a11y/info-page-requirements";
import a11yNeedsReview from "@/lib/site-check/rules/a11y/needs-review";
import a11yNeedsReviewWcag22 from "@/lib/site-check/rules/a11y/needs-review-wcag22";
import a11yOverlayWidget from "@/lib/site-check/rules/a11y/overlay-widget";
import a11yPageNotScanned from "@/lib/site-check/rules/a11y/page-not-scanned";
import a11yFocusHiddenElement from "@/lib/site-check/rules/a11y/probe-focus-hidden-element";
import a11yFocusNotVisible from "@/lib/site-check/rules/a11y/probe-focus-not-visible";
import a11yFocusOrderJump from "@/lib/site-check/rules/a11y/probe-focus-order-jump";
import a11yFocusOrderVisual from "@/lib/site-check/rules/a11y/probe-focus-order-visual";
import a11yFocusTrap from "@/lib/site-check/rules/a11y/probe-focus-trap";
import a11yKeyboardUnreachable from "@/lib/site-check/rules/a11y/probe-keyboard-unreachable";
import a11yProbeNotRun from "@/lib/site-check/rules/a11y/probe-not-run";
import a11yReflowHorizontalScroll from "@/lib/site-check/rules/a11y/probe-reflow";
import a11yTextSpacingClipped from "@/lib/site-check/rules/a11y/probe-text-spacing";
import a11yViolation from "@/lib/site-check/rules/a11y/violation";
import a11yViolationWcag22 from "@/lib/site-check/rules/a11y/violation-wcag22";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Every rule that runs on an accessibility scan. Kept apart from the HTTP registry because the input type differs. */
const accessibilityRules: ReadonlyArray<RuleDefinition<AccessibilityScan>> = [
    a11yViolation,
    a11yViolationWcag22,
    a11yNeedsReview,
    a11yNeedsReviewWcag22,
    a11yBestPractice,
    a11yInfoPageMissing,
    a11yInfoPageAuthority,
    a11yInfoPageLinks,
    a11yInfoPageAxe,
    a11yInfoPageOk,
    a11yInfoPageRequirements,
    a11yInfoPageBarriers,
    a11yInfoPageFeedback,
    a11yInfoPageEnforcement,
    a11yOverlayWidget,
    a11yPageNotScanned,
    a11yDocumentNotTested,
    a11yCoverage,
    a11yClosedRegions,
    a11yReflowHorizontalScroll,
    a11yTextSpacingClipped,
    a11yFocusTrap,
    a11yFocusNotVisible,
    a11yFocusOrderJump,
    a11yFocusOrderVisual,
    a11yKeyboardUnreachable,
    a11yFocusHiddenElement,
    a11yProbeNotRun,
];

export default accessibilityRules;
