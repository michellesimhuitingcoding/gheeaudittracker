import type { EntityType, TaxForm } from "@/generated/prisma/enums";

export const URGENT_GROUPS = [
  { key: "audit", label: "Audit" },
  { key: "tax", label: "Tax" },
  { key: "sole", label: "Sole proprietor, partnership & association" },
  { key: "other", label: "Tax audit & others" },
] as const;
export type UrgentGroup = (typeof URGENT_GROUPS)[number]["key"];

const SOLE: EntityType[] = ["ENTERPRISE", "PARTNERSHIP", "ASSOCIATION"];

// "Other tax service" (tax audit, investigation and the rest) first; then by company type; then audit or tax.
export function urgentGroupOf(item: { audit: boolean; entityType?: EntityType; form?: TaxForm }): UrgentGroup {
  if (item.form === "OTHER") return "other";
  if (item.entityType && SOLE.includes(item.entityType)) return "sole";
  return item.audit ? "audit" : "tax";
}
