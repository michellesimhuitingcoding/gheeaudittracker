import { Role } from "@/generated/prisma/enums";
import { availability } from "@/lib/away/status";
import { db } from "@/lib/db";
import { MANAGER_ROLES, OPERATIONAL_ROLES, PIC_ROLES } from "@/lib/roles";

export type PersonOption = { id: string; name: string; role: Role; away: boolean; awayPeriod: string | null };

async function peopleWithRoles(roles: readonly Role[], include: (string | null | undefined)[]): Promise<PersonOption[]> {
  const keep = include.filter((id): id is string => Boolean(id));
  const staff = await db.staff.findMany({
    where: { OR: [{ role: { in: [...roles] }, active: true }, { id: { in: keep } }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true, role: true, unavailableFrom: true, unavailableTo: true, unavailableReason: true },
  });
  return staff.map((person) => {
    const { away, period } = availability(person);
    return { id: person.id, name: person.name, role: person.role, away, awayPeriod: period };
  });
}

// Choices for the client form; current values stay listed even if that person
// has since left or changed role.
export async function clientPeopleOptions(current?: {
  ownerId: string;
  managerId: string | null;
  partnerId: string | null;
  seniorId: string | null;
  secretarialId?: string | null;
  secretarialAssistantId?: string | null;
  signingPartnerIds: string[];
  assignedStaffIds: string[];
}) {
  const [owners, managers, partners, signingPartners, seniors, assignable, secretarials, secretarialAssistants] = await Promise.all([
    peopleWithRoles(Object.values(Role), [current?.ownerId]),
    peopleWithRoles(MANAGER_ROLES, [current?.managerId]),
    peopleWithRoles(["PARTNER"], [current?.partnerId]),
    peopleWithRoles(["PARTNER"], current?.signingPartnerIds ?? []),
    peopleWithRoles(PIC_ROLES, [current?.seniorId]),
    peopleWithRoles(OPERATIONAL_ROLES, current?.assignedStaffIds ?? []),
    peopleWithRoles(["SECRETARIAL"], [current?.secretarialId]),
    peopleWithRoles(["SECRETARIAL_ASSISTANT"], [current?.secretarialAssistantId]),
  ]);
  return { owners, managers, partners, signingPartners, seniors, assignable, secretarials, secretarialAssistants };
}

export type ClientPeopleOptions = Awaited<ReturnType<typeof clientPeopleOptions>>;
