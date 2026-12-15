import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { MANAGER_ROLES, OPERATIONAL_ROLES, SENIOR_ROLES } from "@/lib/roles";

export type PersonOption = { id: string; name: string };

async function peopleWithRoles(roles: readonly Role[], include: (string | null | undefined)[]) {
  const keep = include.filter((id): id is string => Boolean(id));
  return db.staff.findMany({
    where: { OR: [{ role: { in: [...roles] }, active: true }, { id: { in: keep } }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

// Choices for the client form; current values stay listed even if that person
// has since left or changed role.
export async function clientPeopleOptions(current?: {
  ownerId: string;
  managerId: string | null;
  partnerId: string | null;
  seniorId: string | null;
  signingPartnerIds: string[];
  assignedStaffIds: string[];
}) {
  const [owners, managers, partners, signingPartners, seniors, assignable] = await Promise.all([
    peopleWithRoles([...MANAGER_ROLES, "PARTNER"], [current?.ownerId]),
    peopleWithRoles(MANAGER_ROLES, [current?.managerId]),
    peopleWithRoles(["PARTNER"], [current?.partnerId]),
    peopleWithRoles(["PARTNER"], current?.signingPartnerIds ?? []),
    peopleWithRoles(SENIOR_ROLES, [current?.seniorId]),
    peopleWithRoles(OPERATIONAL_ROLES, current?.assignedStaffIds ?? []),
  ]);
  return { owners, managers, partners, signingPartners, seniors, assignable };
}

export type ClientPeopleOptions = Awaited<ReturnType<typeof clientPeopleOptions>>;
