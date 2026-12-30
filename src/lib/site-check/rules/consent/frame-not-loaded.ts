import { truncateQuote } from "@/lib/site-check/message";
import { READ_ON, snapshotsOf, STEP } from "@/lib/site-check/rules/consent/shared";
import { METHOD_NOTE } from "@/lib/site-check/rules/method-note";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * What the browser did not look at: a request that an embedded frame (a video, a map, a widget) would have made, which the
 * capture did not send because it loads no frame. The guard cannot see a redirect inside a frame, so the refusal is
 * deliberate. Such a request is aborted in the capture, and the rules about contacted hosts leave an aborted request out,
 * so without this result a page with an embedded frame would read as if it contacted nobody. One result per host, over
 * every state and phase, so the host is named once however often it was asked for. It says nothing about whether the
 * host would have been contacted and is not a finding.
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const hosts = new Set(
        CONSENT_STATES.flatMap((state) => snapshotsOf(capture, state))
            .flatMap((snapshot) => snapshot.requests)
            .filter((request) => request.isFrameRefused === true)
            .map((request) => request.host),
    );

    return [...hosts].map((host): RuleResult => {
        return { state: "not-tested", values: { host: truncateQuote(host), reason: METHOD_NOTE } };
    });
};

const frameNotLoaded: RuleDefinition<ConsentCapture> = {
    basis: [
        {
            kind: "note",
            readOn: READ_ON,
            reference: "Nur eine Beobachtung zur Reichweite der Prüfung. Keine Quelle ist dafür nötig",
            referenceEn: "Observation only, about how far the check reaches. No source is needed for it",
        },
    ],
    evaluate,
    fix: {
        change: {
            de: "Die Seite im Browser mit geöffneten Entwicklerwerkzeugen laden und im Netzwerk-Tab ansehen, ob der eingebettete `<iframe>` den Host vor einem Klick im Banner kontaktiert und ob im Frame ein Banner liegt.",
            en: "Load the page in a browser with the developer tools open and look in the network tab at whether the embedded `<iframe>` contacts the host before any click in the banner and whether a banner sits inside the frame.",
        },
        location: "process",
        verify: {
            de: "Das Ergebnis der Prüfung von Hand ist notiert: ob der Host vor dem Klick kontaktiert wird und ob der Frame einen Banner enthält.",
            en: "The result of the manual check is on record: whether the host is contacted before the click and whether the frame holds a banner.",
        },
    },
    group: "consent",
    id: "consent-frame-not-loaded",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Ein eingebetteter Frame wollte `{host}` laden. Die Prüfung lädt keine Frames, deshalb wurde die Anfrage nicht gesendet und der Inhalt des Frames nicht angesehen. Ob `{host}` kontaktiert würde und ob ein Banner im Frame liegt, ist damit nicht geprüft.",
            recommendation: "Den eingebetteten Inhalt von Hand prüfen, zum Beispiel im Browser mit geöffneten Entwicklerwerkzeugen.",
            title: "Ein eingebetteter Frame wurde nicht geladen",
        },
        en: {
            observation:
                "An embedded frame tried to load `{host}`. The check loads no frames, so the request was not sent and the content of the frame was not looked at. Whether `{host}` would be contacted, and whether a banner sits inside the frame, was not checked.",
            recommendation: "Check the embedded content by hand, for example in a browser with the developer tools open.",
            title: "An embedded frame was not loaded",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: STEP.beforeClick,
};

export default frameNotLoaded;
