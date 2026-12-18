import type { Prisma } from "@/generated/prisma/client";

// Companies staff still have work to do for: not removed, not gone to another auditor, and not being
// struck off or wound up (those are followed on their own page). The others keep their records in the
// Master Listing but leave the job screens and reminders.
export const stillOurClient = { removedAt: null, status: { not: "INACTIVE" }, closureCase: { isNot: { withdrawnAt: null } } } satisfies Prisma.ClientWhereInput;
