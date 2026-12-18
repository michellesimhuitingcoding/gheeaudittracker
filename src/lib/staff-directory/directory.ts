import type { Role } from "@/generated/prisma/enums";

export type FilterKey = "ALL" | "LEADERS" | "SENIORS" | "JUNIORS" | "AUDIT_ADMIN" | "SECRETARIAL";

export const FILTERS: readonly { key: FilterKey; label: string }[] = [
  { key: "ALL", label: "All Staff" },
  { key: "LEADERS", label: "Partners & Managers" },
  { key: "SENIORS", label: "Seniors (1 & 2)" },
  { key: "JUNIORS", label: "Juniors and Account Assistants" },
  { key: "AUDIT_ADMIN", label: "Audit Admin" },
  { key: "SECRETARIAL", label: "Secretarial" },
];

type Group = { key: string; label: string; roles: readonly Role[]; filter: Exclude<FilterKey, "ALL"> };

// In firm hierarchy order. Master Admin is a system account, not a grade.
export const GROUPS: readonly Group[] = [
  { key: "partner", label: "Partner", roles: ["PARTNER"], filter: "LEADERS" },
  { key: "senior-manager", label: "Senior Manager", roles: ["SENIOR_MANAGER"], filter: "LEADERS" },
  { key: "manager", label: "Manager", roles: ["MANAGER"], filter: "LEADERS" },
  { key: "assistant-manager", label: "Assistant Manager", roles: ["ASSISTANT_MANAGER"], filter: "LEADERS" },
  { key: "senior-2", label: "Senior 2", roles: ["SENIOR_2"], filter: "SENIORS" },
  { key: "senior-1", label: "Senior 1", roles: ["SENIOR_1"], filter: "SENIORS" },
  { key: "junior-2", label: "Junior 2", roles: ["JUNIOR_2"], filter: "JUNIORS" },
  { key: "junior-1", label: "Junior 1", roles: ["JUNIOR_1"], filter: "JUNIORS" },
  { key: "account-assistant", label: "Account Assistant", roles: ["ACCOUNT_ASSISTANT"], filter: "JUNIORS" },
  {
    key: "audit-admin",
    label: "Audit Administrative",
    roles: ["AUDIT_ADMINISTRATIVE", "ADMIN", "AUDIT_ADMIN_ASSISTANT"],
    filter: "AUDIT_ADMIN",
  },
  { key: "secretarial", label: "Secretarial", roles: ["SECRETARIAL", "SECRETARIAL_ASSISTANT"], filter: "SECRETARIAL" },
];

type Person = { name: string; email: string; staffId: string; role: Role };

// The groups to show, each sorted A to Z by name; empty groups are left out.
export function groupStaff<T extends Person>(staff: readonly T[], filter: FilterKey = "ALL", search = "") {
  const needle = search.trim().toLowerCase();
  const matches = (person: T) =>
    !needle || [person.name, person.email, person.staffId].some((value) => value.toLowerCase().includes(needle));
  return GROUPS.filter((group) => filter === "ALL" || group.filter === filter)
    .map((group) => ({
      ...group,
      members: staff
        .filter((person) => group.roles.includes(person.role) && matches(person))
        .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" })),
    }))
    .filter((group) => group.members.length > 0);
}
