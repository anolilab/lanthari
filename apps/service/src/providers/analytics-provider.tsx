import { useConsent } from "c15t/react";
import type { ReactNode } from "react";
import { useEffect } from "react";

import { redactEvent } from "~/lib/posthog-privacy";
import { getPostHog, setPostHog } from "~/lib/posthog-instance";

// At module scope: the React Compiler does not support a dynamic import inside a component body.
// posthog-js loads only once the visitor has agreed to measurement, so it stays out of every page's first load.
// The second import registers the measuring of load times; without it posthog-js would fetch that script from PostHog's own server.
const loadPostHog = async () => {
    const [{ default: posthog }] = await Promise.all([import("posthog-js"), import("posthog-js/dist/web-vitals")]);

    return posthog;
};

// Development stays silent unless a developer sets localStorage "posthog-dev" to "1", so local sessions send nothing to the live project.
const enabledForEnvironment = (): boolean => {
    if (!import.meta.env.DEV) {
        return true;
    }

    try {
        return localStorage.getItem("posthog-dev") === "1";
    } catch {
        return false;
    }
};

/**
 * Starts PostHog once the visitor agrees to measurement and stops it when they withdraw. Components send events through
 * usePostHog, which reads the singleton kept in `~/lib/posthog-instance`.
 */
export const AnalyticsProvider = ({ children }: { children: ReactNode }): ReactNode => {
    const hasMeasurementConsent = useConsent("measurement");

    useEffect(() => {
        const apiKey = import.meta.env.VITE_POSTHOG_API_KEY;
        const apiHost = import.meta.env.VITE_POSTHOG_HOST;

        // Withdrawn consent stops capturing on an instance that is already loaded. Without one there is nothing to stop.
        if (!hasMeasurementConsent) {
            getPostHog()?.opt_out_capturing();

            return undefined;
        }

        if (!apiKey || !apiHost || !enabledForEnvironment()) {
            return undefined;
        }

        let cancelled = false;

        const start = async (): Promise<void> => {
            let posthog: Awaited<ReturnType<typeof loadPostHog>>;

            try {
                posthog = await loadPostHog();
            } catch (error) {
                // eslint-disable-next-line no-console -- analytics is optional: say that the chunk failed to load, and leave the page alone
                console.warn("PostHog did not load:", error);

                return;
            }

            if (cancelled) {
                return;
            }

            setPostHog(posthog);

            // eslint-disable-next-line no-underscore-dangle -- PostHog's own flag for an instance that has been initialised
            if (!posthog.__loaded) {
                // Page views (with the time on the previous page, how far it was scrolled, the page the visitor came from and the UTM tags of the link), load times and browser errors only: what the privacy text names. Everything else PostHog can do, and the
                // project can switch on from its side, is off here.
                posthog.init(apiKey, {
                    advanced_disable_flags: true,
                    api_host: apiHost,
                    autocapture: false,
                    before_send: redactEvent,
                    capture_dead_clicks: false,
                    capture_exceptions: true,
                    capture_heatmaps: false,
                    capture_pageleave: false,
                    capture_pageview: "history_change",
                    // Attribution would name the element a visitor clicked.
                    capture_performance: { network_timing: false, web_vitals: true, web_vitals_attribution: false },
                    disable_session_recording: true,
                    disable_surveys: true,
                    // The click ids of ad networks and mail tools are masked before they are stored on the device; `redactEvent` drops what is left of them.
                    custom_personal_data_properties: ["gad_source", "mc_cid"],
                    mask_personal_data_properties: true,
                    // Only reached with consent (see the guard above).
                    persistence: "localStorage+cookie",
                    person_profiles: "identified_only",
                });
            }

            // A withdrawal is stored by posthog-js and outlives a reload, so a visitor who agrees again has to be opted back in.
            posthog.opt_in_capturing({ captureEventName: false });
        };

        void start();

        return () => {
            cancelled = true;
        };
    }, [hasMeasurementConsent]);

    return children;
};
