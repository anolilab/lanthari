/**
 * Maps third-party hosts to the vendor behind them, so a report can name a service instead of a host. Every entry
 * carries the page it rests on and the date that page was read.
 *
 * `confirmed` means the vendor's own documentation names the host. `unconfirmed` means the page that is cited was read and
 * does not name the host: the vendor is known from common use, and the report words it as "possibly". The source of an
 * unconfirmed entry is the vendor page that was read, not proof of the host.
 *
 * Sources: vendors' own documentation and terms pages only. Lists published under a non-commercial licence are not used.
 *
 * Maintenance: the `chatbot` entries are vendors of chatbot platforms, so a host of theirs on a page is a reason to ask whether
 * the chat says it is an AI. Whether a given chat uses artificial intelligence is not claimed. Only chatbot platforms are
 * listed, not live-chat products. The list goes stale as vendors move their widgets and new ones appear: re-read each page
 * named as a source at least once a year, and when a customer reports a chat that is not recognised, add its vendor with the
 * page of its own documentation that names the host.
 */

type VendorRole = "advertising" | "analytics" | "cdn" | "chatbot" | "consent" | "fonts" | "maps" | "other" | "payment" | "security" | "social" | "video";

interface VendorEntry {
    confidence: "confirmed" | "unconfirmed";

    /**
     * Exact hosts (`fonts.example.test`) or suffix patterns (`*.example.test`). A suffix pattern matches subdomains at any
     * depth and not the bare domain, so list the bare domain as its own host when the vendor uses it.
     */
    hosts: string[];

    /**
     * The words a privacy policy uses for this vendor, lower case, brand names only: a word several products share (`google`,
     * `maps`, `cloudflare`) names nothing, and a test fails when two services share one. An entry that has them also takes part in
     * the comparison of the privacy policy with the hosts a browser measured (`legal/hosts.ts`). Leave them out and the entry only
     * names the vendor in a report. The first seven services of that comparison (Google Fonts, Google Tag Manager, Google Maps,
     * YouTube, Stripe, Meta, PayPal) are still listed by hand in `legal/hosts.ts`: do not add policy names to their entries here.
     */
    policyNames?: string[];
    role: VendorRole;
    source: { readOn: string; url: string };
    vendor: string;
}

const READ_ON = "2026-11-27";

const GOOGLE_TAG_CSP = "https://developers.google.com/tag-platform/security/guides/csp";

const vendorRegistry: ReadonlyArray<VendorEntry> = [
    {
        confidence: "confirmed",
        hosts: ["cdn.botpress.cloud", "files.bpcontent.cloud"],
        role: "chatbot",
        source: { readOn: "2026-12-05", url: "https://botpress.com/docs/webchat/integrations/react-native/" },
        vendor: "Botpress",
    },
    {
        confidence: "confirmed",
        hosts: ["cdn.voiceflow.com", "general-runtime.voiceflow.com", "runtime-api.voiceflow.com"],
        role: "chatbot",
        source: { readOn: "2026-12-05", url: "https://www.voiceflow.com/docs/documentation/deploy/widget/web-chat-api" },
        vendor: "Voiceflow",
    },
    {
        confidence: "confirmed",
        hosts: ["widget.kommunicate.io"],
        role: "chatbot",
        source: { readOn: "2026-12-05", url: "https://docs.kommunicate.io/docs/web-installation" },
        vendor: "Kommunicate",
    },
    {
        confidence: "confirmed",
        hosts: ["fonts.googleapis.com"],
        role: "fonts",
        source: { readOn: READ_ON, url: "https://developers.google.com/fonts/docs/css2" },
        vendor: "Google Fonts",
    },
    {
        confidence: "confirmed",
        hosts: ["fonts.gstatic.com"],
        role: "fonts",
        source: { readOn: READ_ON, url: "https://developers.google.com/fonts/docs/developer_api" },
        vendor: "Google Fonts",
    },
    {
        confidence: "confirmed",
        hosts: ["www.googletagmanager.com"],
        role: "analytics",
        source: { readOn: READ_ON, url: GOOGLE_TAG_CSP },
        vendor: "Google Tag Manager",
    },
    {
        confidence: "confirmed",
        hosts: ["*.google-analytics.com"],
        policyNames: ["google analytics"],
        role: "analytics",
        source: { readOn: READ_ON, url: GOOGLE_TAG_CSP },
        vendor: "Google Analytics",
    },
    {
        confidence: "confirmed",
        hosts: ["googleads.g.doubleclick.net", "www.googleadservices.com", "pagead2.googlesyndication.com"],
        policyNames: ["google ads", "adwords", "doubleclick"],
        role: "advertising",
        source: { readOn: READ_ON, url: GOOGLE_TAG_CSP },
        vendor: "Google Ads",
    },
    {
        confidence: "confirmed",
        hosts: ["maps.googleapis.com"],
        role: "maps",
        source: { readOn: READ_ON, url: "https://developers.google.com/maps/documentation/javascript/load-maps-js-api" },
        vendor: "Google Maps Platform",
    },
    {
        confidence: "confirmed",
        hosts: ["www.youtube.com"],
        role: "video",
        source: { readOn: READ_ON, url: "https://developers.google.com/youtube/iframe_api_reference" },
        vendor: "YouTube",
    },
    {
        confidence: "confirmed",
        hosts: ["www.youtube-nocookie.com"],
        role: "video",
        source: { readOn: READ_ON, url: "https://support.google.com/youtube/answer/171780" },
        vendor: "YouTube",
    },
    {
        confidence: "confirmed",
        hosts: ["player.vimeo.com"],
        policyNames: ["vimeo"],
        role: "video",
        source: { readOn: READ_ON, url: "https://help.vimeo.com/hc/en-us/articles/12426260232977-Troubleshoot-video-playback" },
        vendor: "Vimeo",
    },
    {
        confidence: "confirmed",
        hosts: ["connect.facebook.net"],
        role: "social",
        source: { readOn: READ_ON, url: "https://developers.facebook.com/docs/javascript/quickstart" },
        vendor: "Meta",
    },
    {
        confidence: "confirmed",
        hosts: ["challenges.cloudflare.com"],
        policyNames: ["cloudflare turnstile", "turnstile"],
        role: "security",
        source: { readOn: READ_ON, url: "https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/" },
        vendor: "Cloudflare Turnstile",
    },
    {
        confidence: "confirmed",
        hosts: ["static.cloudflareinsights.com"],
        policyNames: ["cloudflare web analytics"],
        role: "analytics",
        source: { readOn: READ_ON, url: "https://developers.cloudflare.com/web-analytics/faq/" },
        vendor: "Cloudflare Web Analytics",
    },
    {
        confidence: "confirmed",
        hosts: ["js.hcaptcha.com"],
        policyNames: ["hcaptcha"],
        role: "security",
        source: { readOn: READ_ON, url: "https://docs.hcaptcha.com/" },
        vendor: "hCaptcha",
    },
    {
        confidence: "confirmed",
        hosts: ["cdnjs.cloudflare.com"],
        policyNames: ["cdnjs"],
        role: "cdn",
        source: { readOn: READ_ON, url: "https://cdnjs.com/libraries/jquery" },
        vendor: "cdnjs",
    },
    {
        confidence: "confirmed",
        hosts: ["cdn.jsdelivr.net"],
        policyNames: ["jsdelivr"],
        role: "cdn",
        source: { readOn: READ_ON, url: "https://raw.githubusercontent.com/jsdelivr/jsdelivr/master/README.md" },
        vendor: "jsDelivr",
    },
    {
        confidence: "confirmed",
        hosts: ["unpkg.com"],
        policyNames: ["unpkg"],
        role: "cdn",
        source: { readOn: READ_ON, url: "https://unpkg.com/" },
        vendor: "unpkg",
    },
    {
        confidence: "confirmed",
        hosts: ["js.stripe.com"],
        role: "payment",
        source: { readOn: READ_ON, url: "https://docs.stripe.com/js/including" },
        vendor: "Stripe",
    },
    {
        confidence: "confirmed",
        hosts: ["consent.cookiebot.com"],
        policyNames: ["cookiebot"],
        role: "consent",
        source: { readOn: READ_ON, url: "https://www.cookiebot.com/en/developer/" },
        vendor: "Cookiebot",
    },
    {
        confidence: "confirmed",
        hosts: ["i0.wp.com", "i1.wp.com", "i2.wp.com"],
        role: "cdn",
        source: { readOn: READ_ON, url: "https://jetpack.com/support/site-accelerator/" },
        vendor: "Jetpack Site Accelerator",
    },
    {
        confidence: "confirmed",
        hosts: ["tile.openstreetmap.org"],
        policyNames: ["openstreetmap", "open street map"],
        role: "maps",
        source: { readOn: READ_ON, url: "https://operations.osmfoundation.org/policies/tiles/" },
        vendor: "OpenStreetMap",
    },
    {
        confidence: "confirmed",
        hosts: ["api.mapbox.com"],
        policyNames: ["mapbox"],
        role: "maps",
        source: { readOn: READ_ON, url: "https://docs.mapbox.com/mapbox-gl-js/guides/install/" },
        vendor: "Mapbox",
    },
    {
        confidence: "confirmed",
        hosts: ["www.clarity.ms"],
        policyNames: ["microsoft clarity", "clarity.ms"],
        role: "analytics",
        source: { readOn: READ_ON, url: "https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-setup" },
        vendor: "Microsoft Clarity",
    },
    {
        confidence: "unconfirmed",
        hosts: ["pixel.wp.com"],
        role: "analytics",
        source: { readOn: READ_ON, url: "https://jetpack.com/support/wordpress-com-stats/" },
        vendor: "WordPress.com",
    },
    {
        confidence: "unconfirmed",
        hosts: ["assets.calendly.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://help.calendly.com/hc/en-us/articles/223147027-Embed-options-overview" },
        vendor: "Calendly",
    },
    {
        confidence: "unconfirmed",
        hosts: ["secure.gravatar.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://docs.gravatar.com/avatars/images/" },
        vendor: "Gravatar",
    },
    {
        confidence: "unconfirmed",
        hosts: ["js.hs-scripts.com"],
        role: "analytics",
        source: { readOn: READ_ON, url: "https://knowledge.hubspot.com/reports/install-the-hubspot-tracking-code" },
        vendor: "HubSpot",
    },
    {
        confidence: "unconfirmed",
        hosts: ["www.paypalobjects.com"],
        role: "payment",
        source: { readOn: READ_ON, url: "https://developer.paypal.com/sdk/js/configuration/" },
        vendor: "PayPal",
    },
    {
        confidence: "unconfirmed",
        hosts: ["cdn.shopify.com"],
        role: "cdn",
        source: { readOn: READ_ON, url: "https://shopify.dev/docs/storefronts/themes/best-practices/performance" },
        vendor: "Shopify",
    },
    {
        confidence: "unconfirmed",
        hosts: ["*.list-manage.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://mailchimp.com/help/add-a-signup-form-to-your-website/" },
        vendor: "Mailchimp",
    },
    {
        confidence: "confirmed",
        hosts: ["widget.intercom.io", "js.intercomcdn.com"],
        policyNames: ["intercom"],
        role: "other",
        source: { readOn: "2026-12-11", url: "https://www.intercom.com/help/en/articles/3894-using-intercom-with-a-content-security-policy" },
        vendor: "Intercom",
    },
    {
        confidence: "confirmed",
        hosts: ["kit.fontawesome.com"],
        policyNames: ["font awesome", "fontawesome"],
        role: "fonts",
        source: { readOn: "2026-12-11", url: "https://docs.fontawesome.com/web/setup/host-yourself/webfonts" },
        vendor: "Font Awesome",
    },
    {
        confidence: "confirmed",
        hosts: ["open.spotify.com"],
        policyNames: ["spotify"],
        role: "other",
        source: { readOn: "2026-12-11", url: "https://developer.spotify.com/documentation/embeds/tutorials/using-the-iframe-api" },
        vendor: "Spotify",
    },
    {
        confidence: "confirmed",
        hosts: ["w.soundcloud.com"],
        policyNames: ["soundcloud"],
        role: "other",
        source: { readOn: "2026-12-11", url: "https://developers.soundcloud.com/docs/api/html5-widget" },
        vendor: "SoundCloud",
    },
    {
        confidence: "confirmed",
        hosts: ["js.sentry-cdn.com", "browser.sentry-cdn.com"],
        policyNames: ["sentry"],
        role: "other",
        source: { readOn: "2026-12-11", url: "https://docs.sentry.io/platforms/javascript/install/loader/" },
        vendor: "Sentry",
    },
];

/** Lower case, no trailing dot: how a host is compared. */
const normaliseHost = (host: string): string => {
    const lower = host.trim().toLowerCase();

    return lower.endsWith(".") ? lower.slice(0, -1) : lower;
};

/**
 * How well a pattern fits a host: `Infinity` for an exact host, the length of the suffix for `*.suffix`, 0 for no match.
 * Matching works on whole labels. `evil-example.test` does not match `*.example.test` or `example.test`, because the
 * character before the suffix must be a dot.
 */
const specificity = (pattern: string, host: string): number => {
    if (!pattern.startsWith("*.")) {
        return pattern === host ? Infinity : 0;
    }

    const suffix = pattern.slice(1);

    return host.length > suffix.length && host.endsWith(suffix) ? suffix.length : 0;
};

/** The best entry for a host from the given list: an exact host beats a suffix, a longer suffix beats a shorter one. */
const matchHost = (entries: ReadonlyArray<VendorEntry>, host: string): VendorEntry | undefined => {
    const wanted = normaliseHost(host);
    let best: VendorEntry | undefined;
    let bestScore = 0;

    for (const entry of entries) {
        for (const pattern of entry.hosts) {
            const score = specificity(pattern, wanted);

            if (score > bestScore) {
                best = entry;
                bestScore = score;
            }
        }
    }

    return best;
};

const lookupHost = (host: string): VendorEntry | undefined => matchHost(vendorRegistry, host);

export type { VendorEntry, VendorRole };
export { lookupHost, matchHost, vendorRegistry };
