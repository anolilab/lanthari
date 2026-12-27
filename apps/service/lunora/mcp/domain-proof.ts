/**
 * The proof that this deployment belongs to whoever submits it to ChatGPT's plugin directory: the portal shows a token and reads it back at this address.
 * The answer is exactly the token as plain text, no JSON and no line break. Without `OPENAI_APPS_CHALLENGE` there is nothing to prove: 404.
 */
export const DOMAIN_PROOF_PATH = "/.well-known/openai-apps-challenge";

export const domainProofResponse = (token: string | undefined): Response => {
    const value = token?.trim() ?? "";

    return value === ""
        ? new Response("Not found", { headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" }, status: 404 })
        : new Response(value, { headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" } });
};
