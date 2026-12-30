/** The landing page's check form sends the typed address to the check page as `?address=`, so it is already in the field. */
export const checkSearch = (search: Record<string, unknown>): { address?: string } =>
    typeof search["address"] === "string" && search["address"] !== "" ? { address: search["address"].slice(0, 2048) } : {};
