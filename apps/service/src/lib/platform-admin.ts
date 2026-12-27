/**
 * Whether better-auth's user holds the platform admin role (`user.role`, possibly comma-joined). Only shows the way to `/admin`: every read and
 * action there checks the role on the server. During a support visit the session's user is the visited person, so the way is not shown.
 */
export const isPlatformAdmin = (user: object | null | undefined): boolean => {
    const role = (user as { role?: unknown } | null | undefined)?.role;

    return typeof role === "string" && role.split(",").some((entry) => entry.trim() === "admin");
};
