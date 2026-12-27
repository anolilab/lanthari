import { useSiteFlags } from "~/hooks/use-site-flags";

/** Whether Pro and Agency can be bought (`PAID_PLANS_ENABLED`), from the root route's loader (see `useSiteFlags`). */
export const usePaidPlansOnSale = (): boolean => useSiteFlags().paidPlansOnSale;
