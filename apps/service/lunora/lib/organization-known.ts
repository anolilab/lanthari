/** Whether the platform knows an organisation that is not deleted. Its table is global (a D1 table), which the unit tests' shard has no writer for, so they stand in for this. */
import type { MutationCtx } from "#lunora/_generated/server.js";

export const organizationKnown = async (ctx: Pick<MutationCtx, "db">, organizationId: string): Promise<boolean> => {
    const { page } = await ctx.db.saas_organizations.findMany({ where: { organizationId: { in: [organizationId] } } });

    return page[0] !== undefined && page[0].status !== "deleted";
};
