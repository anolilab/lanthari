/** An IPv4 address as it is; an IPv6 address by its /64, which one client usually holds whole. */
export const addressKey = (address: string): string => {
    if (!address.includes(":")) {
        return address;
    }

    const [head = "", tail = ""] = address.split("::");
    const left = head === "" ? [] : head.split(":");
    const right = tail === "" ? [] : tail.split(":");
    const groups = address.includes("::") ? [...left, ...Array.from({ length: 8 - left.length - right.length }, () => "0"), ...right] : left;

    return `${groups
        .slice(0, 4)
        .map((group) => group.toLowerCase().replace(/^0+(?=.)/, ""))
        .join(":")}::/64`;
};
