import { classifyBannerButton } from "@/lib/site-check/consent/labels";
import type { PageSnapshot } from "@/lib/site-check/snapshot";

/** True when the snapshot shows the banner: it covers the viewport, or a button that reads as accept or reject is in the viewport. A settings button alone does not count: sites keep one after the choice. A heuristic over the button labels. */
const isBannerShown = (snapshot: PageSnapshot): boolean =>
    snapshot.bannerCoversViewport || snapshot.buttons.some((button) => button.isInViewport && ["accept", "reject"].includes(classifyBannerButton(button.text)));

export { isBannerShown };
