/** Who gets an organisation when the only owner deletes their account (`lunora/auth/index.ts`). Pure, so the rule can be tested on its own. */

export interface TeamMember {
    createdAt: Date | number | string;
    id: string;
    role: string;
    userId: string;
}

const holds = (member: TeamMember, role: string): boolean => member.role.split(",").some((entry) => entry.trim() === role);

export const isOwner = (member: TeamMember): boolean => holds(member, "owner");

/**
 * Who may become the next owner, best first: the admins by how long they have been there, then the members likewise. A viewer or a client never does, nor
 * does `leaving`. Empty when nobody is left who could run the organisation.
 */
export const successorsOf = (members: readonly TeamMember[], leaving: string): TeamMember[] => {
    const longest = members
        .filter((member) => member.userId !== leaving)
        .toSorted((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id.localeCompare(b.id));
    const admins = longest.filter((member) => holds(member, "admin"));

    return [...admins, ...longest.filter((member) => !holds(member, "admin") && holds(member, "member"))];
};

/** What the person is shown before they ask for the deletion of their account: the organisations they own alone, and what becomes of each. */
export interface AccountDeletionPreview {
    deleted: { id: string; name: string }[];
    /** `successor` is the name of the member it passes to. */
    handedOver: { id: string; name: string; successor: string }[];
}
