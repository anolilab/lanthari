import type { PostHog } from "posthog-js";

/** Holds the PostHog singleton once the analytics provider has loaded it after consent; empty before that. */
const holder: { instance: PostHog | undefined } = { instance: undefined };

export const getPostHog = (): PostHog | undefined => holder.instance;

export const setPostHog = (posthog: PostHog | undefined): void => {
    holder.instance = posthog;
};
