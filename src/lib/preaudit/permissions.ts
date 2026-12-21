import type { Role } from "@/generated/prisma/enums";
import { isManagerOf } from "@/lib/clients/manager-of";
import { MANAGER_ROLES, PIC_ROLES } from "@/lib/roles";

// Who may do what on a Pre-Audit. Pure code, so every rule is unit-tested and the screens use the same answers as the server.
// Every check is made on the person as they are in the database now (role, active, locked, last day), never on the sign-in session.

export type LiveStaff = { id: string; role: Role; active: boolean; lockedAt: Date | null; lastDay: Date | null };

export const isLive = (staff: LiveStaff | null | undefined, today: string): staff is LiveStaff =>
  !!staff && staff.active && staff.lockedAt === null && (staff.lastDay === null || staff.lastDay.toISOString().slice(0, 10) >= today);

// The people responsible for this job and period (not the company's latest standing team).
export type PreAuditPeople = {
  picId: string | null;
  assistantIds: string[];
  // The people allowed to submit: the person in charge, or the assigned Junior(s) when there is no Senior.
  submitterIds: string[];
  juniorOnly: boolean;
  managerId: string | null;
  jointManagerIds: string[];
  partnerId: string | null;
  signingPartnerIds: string[];
};

export function submittersOf(team: { seniorId: string | null; assignedStaff: { id: string; role: Role }[] }): { submitterIds: string[]; juniorOnly: boolean } {
  if (team.seniorId) return { submitterIds: [team.seniorId], juniorOnly: false };
  return { submitterIds: team.assignedStaff.filter((row) => PIC_ROLES.includes(row.role)).map((row) => row.id), juniorOnly: true };
}

const managers = (people: PreAuditPeople) => ({ managerId: people.managerId, jointManagerIds: people.jointManagerIds });

export const isManagerRoleStaff = (staff: LiveStaff) => MANAGER_ROLES.includes(staff.role);
export const isReviewingManager = (staff: LiveStaff, people: PreAuditPeople) => isManagerRoleStaff(staff) && isManagerOf(staff.id, managers(people));
export const isSigningPartner = (staff: LiveStaff, people: PreAuditPeople) =>
  staff.role === "PARTNER" && (people.partnerId === staff.id || people.signingPartnerIds.includes(staff.id));

// The person in charge and the assistants on THIS job fill in the form. Retained access to a company confers nothing here.
export const canEditForm = (staff: LiveStaff, people: PreAuditPeople): boolean => staff.id === people.picId || people.assistantIds.includes(staff.id);
export const canSubmitForm = (staff: LiveStaff, people: PreAuditPeople): boolean => people.submitterIds.includes(staff.id);
// With no Senior on the team, the Manager helps with the technical planning section only.
export const canHelpWithWork = (staff: LiveStaff, people: PreAuditPeople): boolean => people.juniorOnly && isReviewingManager(staff, people);

export type Delegation = { delegatedToId: string | null; delegatedVersion: number | null };
// The named Manager the Partner handed this one reviewed version to. It lapses when the version changes.
export const isDelegateFor = (staff: LiveStaff, people: PreAuditPeople, delegation: Delegation, versionNumber: number): boolean =>
  delegation.delegatedToId === staff.id && delegation.delegatedVersion === versionNumber && isReviewingManager(staff, people);
export const canApprove = (staff: LiveStaff, people: PreAuditPeople, delegation: Delegation, versionNumber: number): boolean =>
  isSigningPartner(staff, people) || isDelegateFor(staff, people, delegation, versionNumber);

// Who may read a Pre-Audit: the people on the job, the client's Managers and Partners, any Partner (firm-wide monitoring) and the Master Admin.
export const canViewPreAudit = (staff: LiveStaff, people: PreAuditPeople): boolean =>
  canEditForm(staff, people) || isReviewingManager(staff, people) || staff.role === "PARTNER" || staff.role === "MASTER_ADMIN";
