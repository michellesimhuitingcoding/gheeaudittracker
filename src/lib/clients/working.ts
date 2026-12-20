import type { Prisma } from "@/generated/prisma/client";

// Companies staff still have work to do for: not removed, not gone to another auditor, and not being
// struck off or wound up (those are followed on their own page). The others keep their records in the
// Master Listing but leave the job screens and reminders.
export const stillOurClient = { removedAt: null, status: { not: "INACTIVE" }, closureCase: { isNot: { withdrawnAt: null } } } satisfies Prisma.ClientWhereInput;

// A new regular job is not opened for a company that has been taken off the listing or has gone to another
// auditor. Jobs already open keep their history, and a company being struck off or wound up can still be worked on.
export function newJobBlocked(client: { removedAt: Date | null; status: string }): string | null {
  if (client.removedAt) return "This company has been removed from the listing, so no new job can be opened for it.";
  if (client.status === "INACTIVE") return "This company has gone to another auditor, so no new job can be opened for it.";
  return null;
}
