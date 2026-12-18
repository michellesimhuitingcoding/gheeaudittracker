import type { Role } from "@/generated/prisma/enums";
import { MANAGER_ROLES } from "@/lib/roles";

// Roles that may see a bookkeeping amount at all. The audit log has no company at hand,
// so it uses this list; the company page also checks the company (see service.ts).
export const BOOKKEEPING_AMOUNT_ROLES: readonly Role[] = ["AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT", "ADMIN", "MASTER_ADMIN", "PARTNER", ...MANAGER_ROLES];
