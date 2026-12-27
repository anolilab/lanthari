/** Follows the provider's answer: `{ redirect: true, url }` names the next step of the authorization. */
export const followRedirect = (data: unknown): boolean => {
    const url = typeof data === "object" && data !== null && "url" in data ? (data as { url: unknown }).url : undefined;

    if (typeof url !== "string" || url === "") {
        return false;
    }

    globalThis.location.assign(url);

    return true;
};
