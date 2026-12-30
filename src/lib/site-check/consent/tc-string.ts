/**
 * Decodes an IAB Transparency and Consent Framework (TCF) v2 consent string. Only the fields the check judges are read:
 * the CMP, the policy and list versions and whether the string records consent for purposes or vendors. The decoder
 * reads the Core String without a dependency and returns undefined for anything that is not a complete v2 Core String.
 * A GPP string (`DBABMA~…`) is tried by its `~` sections and the first section that decodes as a TC String counts.
 */

interface DecodedTcString {
    cmpId: number;
    cmpVersion: number;
    isServiceSpecific: boolean;
    /** The 1-based purpose IDs that the string records as consented. */
    purposeConsentIds: number[];
    tcfPolicyVersion: number;
    vendorConsentCount: number;
    vendorListVersion: number;
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const VALUES = new Map<string, number>([...ALPHABET].map((char, index) => [char, index]));
const MAX_VENDOR_BITS = 32_768;
const MAX_RANGE_ENTRIES = 1000;

const decodeBits = (text: string): number[] | undefined => {
    const clean = text.split(".")[0]?.replaceAll("=", "").trim() ?? "";

    if (clean === "") {
        return undefined;
    }

    const bits: number[] = [];

    for (const char of clean) {
        const value = VALUES.get(char);

        if (value === undefined) {
            return undefined;
        }

        for (let offset = 5; offset >= 0; offset -= 1) {
            bits.push((value >> offset) & 1);
        }
    }

    return bits;
};

class BitReader {
    private bit = 0;
    private readonly bits: ReadonlyArray<number>;

    public constructor(bits: ReadonlyArray<number>) {
        this.bits = bits;
    }

    public read(count: number): number | undefined {
        if (count < 0 || this.bit + count > this.bits.length) {
            return undefined;
        }

        let value = 0;

        for (let index = 0; index < count; index += 1) {
            value = value * 2 + (this.bits[this.bit + index] ?? 0);
        }

        this.bit += count;

        return value;
    }
}

/** Decode one TC String. Returns undefined when the input is not a complete TCF v2 Core String. */
const decodeTcString = (value: string): DecodedTcString | undefined => {
    const bits = decodeBits(value);

    if (bits === undefined) {
        return undefined;
    }

    const reader = new BitReader(bits);
    const version = reader.read(6);

    if (version !== 2) {
        return undefined;
    }

    const created = reader.read(36);
    const updated = reader.read(36);
    const cmpId = reader.read(12);
    const cmpVersion = reader.read(12);
    const screen = reader.read(6);
    const language = reader.read(12);
    const vendorListVersion = reader.read(12);
    const tcfPolicyVersion = reader.read(6);
    const isServiceSpecific = reader.read(1);
    const nonStandard = reader.read(1);
    const specialFeatures = reader.read(12);
    const purposes = reader.read(24);
    const legitimate = reader.read(24);
    const purposeOne = reader.read(1);
    const publisherCountry = reader.read(12);

    if (
        created === undefined ||
        updated === undefined ||
        cmpId === undefined ||
        cmpVersion === undefined ||
        screen === undefined ||
        language === undefined ||
        vendorListVersion === undefined ||
        tcfPolicyVersion === undefined ||
        isServiceSpecific === undefined ||
        nonStandard === undefined ||
        specialFeatures === undefined ||
        purposes === undefined ||
        legitimate === undefined ||
        purposeOne === undefined ||
        publisherCountry === undefined
    ) {
        return undefined;
    }

    const maxVendorId = reader.read(16);
    const isRangeEncoding = reader.read(1);

    if (maxVendorId === undefined || isRangeEncoding === undefined || maxVendorId > MAX_VENDOR_BITS) {
        return undefined;
    }

    let vendorConsentCount = 0;

    if (isRangeEncoding === 0) {
        for (let vendor = 0; vendor < maxVendorId; vendor += 1) {
            const bit = reader.read(1);

            if (bit === undefined) {
                return undefined;
            }

            vendorConsentCount += bit;
        }
    } else {
        const entries = reader.read(12);

        if (entries === undefined || entries > MAX_RANGE_ENTRIES) {
            return undefined;
        }

        for (let index = 0; index < entries; index += 1) {
            const isRange = reader.read(1);
            const start = reader.read(16);

            if (isRange === undefined || start === undefined) {
                return undefined;
            }

            const end = isRange === 1 ? reader.read(16) : start;

            if (end === undefined || end < start) {
                return undefined;
            }

            vendorConsentCount += end - start + 1;
        }
    }

    const purposeConsentIds: number[] = [];

    for (let purpose = 1; purpose <= 24; purpose += 1) {
        if (((purposes >> (24 - purpose)) & 1) === 1) {
            purposeConsentIds.push(purpose);
        }
    }

    // The language, screen, non-standard-texts flag, Purpose 1 treatment and publisher country are read and not judged.
    void language;
    void screen;
    void nonStandard;
    void purposeOne;
    void publisherCountry;

    return {
        cmpId,
        cmpVersion,
        isServiceSpecific: isServiceSpecific === 1,
        purposeConsentIds,
        tcfPolicyVersion,
        vendorConsentCount,
        vendorListVersion,
    };
};

/** Decode a plain TC String or the TCF section of a GPP string (`…~<section>~…`). */
const decodeConsentString = (value: string): DecodedTcString | undefined => {
    const direct = decodeTcString(value);

    if (direct !== undefined) {
        return direct;
    }

    if (!value.includes("~")) {
        return undefined;
    }

    for (const part of value.split("~").slice(1)) {
        const decoded = decodeTcString(part);

        if (decoded !== undefined) {
            return decoded;
        }
    }

    return undefined;
};

export { decodeConsentString, decodeTcString };
export type { DecodedTcString };
