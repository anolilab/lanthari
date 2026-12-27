import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { ConsentBanner, ConsentDialog } from "c15t/react";
import type { PostHog } from "posthog-js";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { usePostHog } from "../../src/hooks/use-posthog";
import { setPostHog } from "../../src/lib/posthog-instance";
import { AnalyticsProvider } from "../../src/providers/analytics-provider";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";

const consent = vi.hoisted(() => ({ measurement: false }));

// A server render never has an answer to the banner, so the test says what the visitor chose.
vi.mock("c15t/react", async (importOriginal) => ({ ...(await importOriginal<typeof import("c15t/react")>()), useConsent: () => consent.measurement }));

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const render = (node: ReactNode): string => renderToString(createElement(I18nProvider, { i18n }, createElement(ConsentManagerProvider, undefined, node)));

/** Renders a component that hands out the hook's `capture`, so a test can call it after the render, the way a click handler does. */
const captureOf = (): ReturnType<typeof usePostHog>["capture"] => {
    let captured: ReturnType<typeof usePostHog>["capture"] | undefined;

    const Sender = (): null => {
        captured = usePostHog().capture;

        return null;
    };

    render(createElement(AnalyticsProvider, undefined, createElement(Sender)));

    if (!captured) {
        throw new Error("the sender did not render");
    }

    return captured;
};

describe("consent and analytics", () => {
    afterEach(() => {
        consent.measurement = false;
        setPostHog(undefined);
    });

    it("renders the banner and the dialog on the server without throwing", () => {
        expect(() => render(createElement("div", undefined, createElement(ConsentBanner, { hideBranding: true }), createElement(ConsentDialog, { hideBranding: true })))).not.toThrow();
    });

    it("drops an event while the visitor has not agreed to measurement, even with posthog-js loaded", () => {
        const capture = vi.fn();

        setPostHog({ capture } as unknown as PostHog);
        captureOf()("site_created");

        expect(capture).not.toHaveBeenCalled();
    });

    it("sends an event to a posthog-js that loaded after the component rendered", () => {
        const capture = vi.fn();

        consent.measurement = true;

        const send = captureOf();

        setPostHog({ capture } as unknown as PostHog);
        send("credential_created", { kind: "token" });

        expect(capture).toHaveBeenCalledWith("credential_created", { kind: "token" }, { send_instantly: true });
    });
});
