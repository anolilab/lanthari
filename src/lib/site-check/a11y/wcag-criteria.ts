/**
 * The success criteria of WCAG 2.2 at level A and AA, as the W3C writes them (https://www.w3.org/TR/WCAG22/, read
 * 2026-11-27; the list is in `notes/law-sources/accessibility.md` section 4). Titles are the W3C's English titles in
 * both languages. `isNewIn22` marks the six criteria that WCAG 2.1 does not have.
 *
 * WCAG 2.1 A and AA has 50 criteria: these 55 minus the six `isNewIn22` ones, plus 4.1.1 Parsing, which WCAG 2.2
 * removed. It is kept apart in `WCAG21_PARSING` so the list never counts 56.
 */

interface WcagCriterion {
    id: string;
    isNewIn22: boolean;
    level: "A" | "AA";
    title: string;
}

const criterion = (id: string, title: string, level: "A" | "AA", isNewIn22 = false): WcagCriterion => {
    return { id, isNewIn22, level, title };
};

const WCAG22_CRITERIA: ReadonlyArray<WcagCriterion> = [
    criterion("1.1.1", "Non-text Content", "A"),
    criterion("1.2.1", "Audio-only and Video-only (Prerecorded)", "A"),
    criterion("1.2.2", "Captions (Prerecorded)", "A"),
    criterion("1.2.3", "Audio Description or Media Alternative (Prerecorded)", "A"),
    criterion("1.2.4", "Captions (Live)", "AA"),
    criterion("1.2.5", "Audio Description (Prerecorded)", "AA"),
    criterion("1.3.1", "Info and Relationships", "A"),
    criterion("1.3.2", "Meaningful Sequence", "A"),
    criterion("1.3.3", "Sensory Characteristics", "A"),
    criterion("1.3.4", "Orientation", "AA"),
    criterion("1.3.5", "Identify Input Purpose", "AA"),
    criterion("1.4.1", "Use of Color", "A"),
    criterion("1.4.2", "Audio Control", "A"),
    criterion("1.4.3", "Contrast (Minimum)", "AA"),
    criterion("1.4.4", "Resize Text", "AA"),
    criterion("1.4.5", "Images of Text", "AA"),
    criterion("1.4.10", "Reflow", "AA"),
    criterion("1.4.11", "Non-text Contrast", "AA"),
    criterion("1.4.12", "Text Spacing", "AA"),
    criterion("1.4.13", "Content on Hover or Focus", "AA"),
    criterion("2.1.1", "Keyboard", "A"),
    criterion("2.1.2", "No Keyboard Trap", "A"),
    criterion("2.1.4", "Character Key Shortcuts", "A"),
    criterion("2.2.1", "Timing Adjustable", "A"),
    criterion("2.2.2", "Pause, Stop, Hide", "A"),
    criterion("2.3.1", "Three Flashes or Below Threshold", "A"),
    criterion("2.4.1", "Bypass Blocks", "A"),
    criterion("2.4.2", "Page Titled", "A"),
    criterion("2.4.3", "Focus Order", "A"),
    criterion("2.4.4", "Link Purpose (In Context)", "A"),
    criterion("2.4.5", "Multiple Ways", "AA"),
    criterion("2.4.6", "Headings and Labels", "AA"),
    criterion("2.4.7", "Focus Visible", "AA"),
    criterion("2.4.11", "Focus Not Obscured (Minimum)", "AA", true),
    criterion("2.5.1", "Pointer Gestures", "A"),
    criterion("2.5.2", "Pointer Cancellation", "A"),
    criterion("2.5.3", "Label in Name", "A"),
    criterion("2.5.4", "Motion Actuation", "A"),
    criterion("2.5.7", "Dragging Movements", "AA", true),
    criterion("2.5.8", "Target Size (Minimum)", "AA", true),
    criterion("3.1.1", "Language of Page", "A"),
    criterion("3.1.2", "Language of Parts", "AA"),
    criterion("3.2.1", "On Focus", "A"),
    criterion("3.2.2", "On Input", "A"),
    criterion("3.2.3", "Consistent Navigation", "AA"),
    criterion("3.2.4", "Consistent Identification", "AA"),
    criterion("3.2.6", "Consistent Help", "A", true),
    criterion("3.3.1", "Error Identification", "A"),
    criterion("3.3.2", "Labels or Instructions", "A"),
    criterion("3.3.3", "Error Suggestion", "AA"),
    criterion("3.3.4", "Error Prevention (Legal, Financial, Data)", "AA"),
    criterion("3.3.7", "Redundant Entry", "A", true),
    criterion("3.3.8", "Accessible Authentication (Minimum)", "AA", true),
    criterion("4.1.2", "Name, Role, Value", "A"),
    criterion("4.1.3", "Status Messages", "AA"),
];

/** In WCAG 2.1 and not in 2.2. No current axe rule is tagged to it, so it counts as not tested for the 2.1 baseline. */
const WCAG21_PARSING: WcagCriterion = criterion("4.1.1", "Parsing", "A");

/** The criteria of WCAG 2.1 at level A and AA: 50. */
const WCAG21_CRITERIA: ReadonlyArray<WcagCriterion> = [...WCAG22_CRITERIA.filter((entry) => !entry.isNewIn22), WCAG21_PARSING];

export type { WcagCriterion };
export { WCAG21_CRITERIA, WCAG21_PARSING, WCAG22_CRITERIA };
