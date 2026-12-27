import type { ChannelKind } from "../../lunora/lib/channel-url";
import type { FindingStatus } from "../../lunora/lib/finding-status";

/**
 * Every event the app sends to PostHog, with the properties it may carry. Only fixed choices and counts go in: never an
 * address, a name, an e-mail address or an id, and no property named after a URL, path or referrer (the privacy filter rewrites
 * those). The privacy page lists these actions by group, so a new event is added here and in that text together.
 */
export interface AnalyticsEvents {
    alert_channel_added: { kind: ChannelKind };
    branding_saved: undefined;
    change_settings_saved: undefined;
    checkout_started: undefined;
    client_invited: undefined;
    credential_created: { kind: "api_key" | "token" };
    finding_status_changed: { count: number; status: FindingStatus };
    free_check_started: undefined;
    manual_check_recorded: undefined;
    proof_checked: undefined;
    run_shared: undefined;
    run_started: undefined;
    sign_up_completed: undefined;
    site_created: undefined;
    statement_drafted: undefined;
}

export type AnalyticsEvent = keyof AnalyticsEvents;

/** The arguments after the event name: the properties when the event has any, nothing when it has none. */
export type AnalyticsProperties<E extends AnalyticsEvent> = AnalyticsEvents[E] extends undefined ? [] : [AnalyticsEvents[E]];
