import type { Role } from "@/generated/prisma/enums";
import { MANAGER_ROLES } from "@/lib/roles";

// Who can open the Strike Off & Winding Up pages.
export const VIEW_CLOSURES: readonly Role[] = [
  "SECRETARIAL",
  "SECRETARIAL_ASSISTANT",
  "PARTNER",
  ...MANAGER_ROLES,
  "ADMIN",
  "AUDIT_ADMIN_MANAGER",
  "MASTER_ADMIN",
];

// Who can open a case, change its details and move its stage.
export const MANAGE_CLOSURES: readonly Role[] = ["SECRETARIAL", "PARTNER", ...MANAGER_ROLES, "ADMIN"];

export const canViewClosures = (role: Role): boolean => VIEW_CLOSURES.includes(role);
export const canManageClosures = (role: Role): boolean => MANAGE_CLOSURES.includes(role);
