import type { DecodedTcString } from "@/lib/site-check/consent/tc-string";
import { decodeConsentString } from "@/lib/site-check/consent/tc-string";
import type { PageSnapshot } from "@/lib/site-check/snapshot";

/**
 * The TCF consent strings of the snapshots that record consent for at least one purpose or vendor, deduplicated by their
 * content. Shared by the rules for consent before a choice and consent after rejecting, so both read the strings alike.
 */
const consentedTcStrings = (snapshots: ReadonlyArray<PageSnapshot>): DecodedTcString[] => {
    const seen = new Set<string>();
    const found: DecodedTcString[] = [];

    for (const snapshot of snapshots) {
        for (const entry of snapshot.signals?.tcStrings ?? []) {
            const decoded = decodeConsentString(entry.value);

            if (decoded === undefined || (decoded.purposeConsentIds.length === 0 && decoded.vendorConsentCount === 0)) {
                continue;
            }

            const key = `${decoded.cmpId}|${decoded.vendorListVersion}|${decoded.purposeConsentIds.join(",")}|${decoded.vendorConsentCount}`;

            if (!seen.has(key)) {
                seen.add(key);
                found.push(decoded);
            }
        }
    }

    return found;
};

/** The string with the most consented purposes and vendors, or undefined when none records consent. */
const strongestTcString = (decoded: ReadonlyArray<DecodedTcString>): DecodedTcString | undefined =>
    [...decoded].sort(
        (first, second) => second.purposeConsentIds.length + second.vendorConsentCount - (first.purposeConsentIds.length + first.vendorConsentCount),
    )[0];

export { consentedTcStrings, strongestTcString };
