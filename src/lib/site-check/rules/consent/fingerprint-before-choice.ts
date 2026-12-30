import { guarded, inPhase, STEP, tdddg } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * Calls to browser interfaces that fingerprinting scripts commonly use (`canvas.toDataURL`, constructing an audio
 * context) before any choice in the banner. The watcher counts calls only; the finding does not say that a visitor was
 * identified or that the calls were meant for fingerprinting.
 */

const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const snapshots = inPhase(capture, "none", "first-load");
    const canvas = snapshots.reduce((sum, snapshot) => sum + (snapshot.signals?.fingerprint.canvasToDataURL ?? 0), 0);
    const audio = snapshots.reduce((sum, snapshot) => sum + (snapshot.signals?.fingerprint.audioContext ?? 0), 0);

    if (canvas === 0 && audio === 0) {
        return [];
    }

    return [{ state: "found", values: { audio, canvas, url: capture.origin } }];
};

const fingerprintBeforeChoice: RuleDefinition<ConsentCapture> = {
    basis: [tdddg("§ 25 Abs. 1")],
    evaluate: guarded({ phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Vor einer Auswahl im Banner keine Aufrufe von `canvas.toDataURL` oder eines Audio-Kontexts auslösen, die zur Wiedererkennung dienen können. Solche Aufrufe erst nach einer Einwilligung starten oder entfernen. Ob ein Aufruf eine Einwilligung braucht, entscheidet die Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt.",
            en: "Do not trigger `canvas.toDataURL` or an audio context before a choice in the banner if they can serve recognition. Start such calls only after consent or remove them. A data protection officer or a lawyer decides whether a call needs consent.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Beim ersten Aufruf der Seite ohne Klick im Banner zählt der Aufruf von `canvas.toDataURL` und die Erzeugung eines Audio-Kontexts null Mal.",
            en: "On the first load of the page without a click in the banner, calls to `canvas.toDataURL` and audio context creation count zero.",
        },
    },
    group: "consent",
    id: "consent-fingerprinting-before-choice",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Vor jeder Auswahl im Banner wurde auf `{url}` eine für Fingerprinting bekannte Browserschnittstelle aufgerufen, nämlich `canvas.toDataURL` {canvas}-mal und ein Audio-Kontext {audio}-mal. Die Prüfung sagt nicht, ob damit ein Besucher wiedererkannt wurde.",
            recommendation: "Die Aufrufe vor der Auswahl im Banner prüfen und stoppen, wenn sie nicht für die Funktion der Seite nötig sind.",
            title: "Eine Schnittstelle für Fingerprinting wurde vor jeder Auswahl aufgerufen",
        },
        en: {
            observation:
                "Before any choice in the banner, a browser interface often used for fingerprinting was called on `{url}`: `canvas.toDataURL` {canvas} times and an audio context {audio} times. The check does not say whether a visitor was recognised with it.",
            recommendation: "Check the calls before the choice in the banner and stop them where they are not needed for the page's function.",
            title: "A fingerprinting-capable interface was called before any choice",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.beforeClick,
};

export default fingerprintBeforeChoice;
