import type { ClosureStage, Role } from "@/generated/prisma/enums";
import { MANAGER_ROLES, AUDIT_ADMINISTRATIVE_ROLES } from "@/lib/roles";

const SECRETARIAL: readonly Role[] = ["SECRETARIAL", "SECRETARIAL_ASSISTANT"];
// These update a case at any stage, and may withdraw it.
const FULL: readonly Role[] = [...MANAGER_ROLES, ...AUDIT_ADMINISTRATIVE_ROLES, "AUDIT_ADMIN_ASSISTANT", "ADMIN"];
// Secretarial's own part: the resolution, the SSM lodgement, the gazette and the dissolution.
const SECRETARIAL_STAGES: readonly ClosureStage[] = [
  "RESOLUTION_CESSATION",
  "SSM_LODGEMENT_OR_LIQUIDATOR",
  "GAZETTE_OR_ASSET_REALISATION",
  "DISSOLVED_STRUCK_OFF",
];

// Who can open the Strike Off & Winding Up pages.
export const VIEW_CLOSURES: readonly Role[] = [...SECRETARIAL, ...FULL, "PARTNER", "MASTER_ADMIN"];
// Who can open a case and change its details.
export const MANAGE_CLOSURES: readonly Role[] = [...SECRETARIAL, ...FULL];

export const canViewClosures = (role: Role): boolean => VIEW_CLOSURES.includes(role);
export const canManageClosures = (role: Role): boolean => MANAGE_CLOSURES.includes(role);
export const canWithdrawClosure = (role: Role): boolean => FULL.includes(role);
export const isSecretarial = (role: Role): boolean => SECRETARIAL.includes(role);
export const canMoveClosureTo = (role: Role, to: ClosureStage): boolean =>
  FULL.includes(role) || (SECRETARIAL.includes(role) && SECRETARIAL_STAGES.includes(to));
