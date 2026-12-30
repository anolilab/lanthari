import { useConsent } from "c15t/react";

import type { AnalyticsEvent, AnalyticsProperties } from "~/lib/analytics-events";
import { getPostHog } from "~/lib/posthog-instance";

interface ConsentAwarePostHog {
    capture: <E extends AnalyticsEvent>(event: E, ...properties: AnalyticsProperties<E>) => void;
}

/**
 * PostHog for components. A call is dropped while the visitor has not agreed to measurement, and also while posthog-js has
 * not loaded yet: the provider fetches it only after consent, so it stays out of the first page load. The instance is read
 * when the call happens, because the chunk can arrive after the component rendered.
 */
export const usePostHog = (): ConsentAwarePostHog => {
    const hasMeasurementConsent = useConsent("measurement");

    return {
        capture: (event, ...[properties]) => {
            if (hasMeasurementConsent) {
                getPostHog()?.capture(event, properties, { send_instantly: true });
            }
        },
    };
};
