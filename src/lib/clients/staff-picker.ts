import type { Role } from "@/generated/prisma/enums";

type Group = { key: string; label: string; role: Role };

// The grades that can be assigned to a client's work, in the order listed.
export const PICKER_GROUPS: readonly Group[] = [
  { key: "senior-2", label: "Senior 2", role: "SENIOR_2" },
  { key: "senior-1", label: "Senior 1", role: "SENIOR_1" },
  { key: "junior-2", label: "Junior 2", role: "JUNIOR_2" },
  { key: "junior-1", label: "Junior 1", role: "JUNIOR_1" },
  { key: "account-assistant", label: "Account Assistant", role: "ACCOUNT_ASSISTANT" },
  { key: "audit-admin", label: "Audit Administrative", role: "AUDIT_ADMINISTRATIVE" },
];

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

// The groups to show for a tab and a search, each A to Z. Someone assigned
// earlier who has since changed role is listed under Other on the All tab.
export function pickerGroups<T extends { name: string; role: Role }>(people: readonly T[], tab = "all", search = "") {
  const needle = search.trim().toLowerCase();
  const matching = people.filter((person) => person.name.toLowerCase().includes(needle)).sort(byName);
  const grouped = PICKER_GROUPS.map((group) => ({
    key: group.key,
    label: group.label,
    members: matching.filter((person) => person.role === group.role),
  }));
  const other = {
    key: "other",
    label: "Other",
    members: matching.filter((person) => !PICKER_GROUPS.some((group) => group.role === person.role)),
  };
  return [...grouped, other].filter((group) => group.members.length > 0 && (tab === "all" || group.key === tab));
}
