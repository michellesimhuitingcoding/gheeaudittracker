import { isManagerOf } from "@/lib/clients/manager-of";
import type { Prisma } from "@/generated/prisma/client";
import { AuditStage, type Role } from "@/generated/prisma/enums";
import { MANAGER_ROLES, OPERATIONAL_ROLES, AUDIT_ADMINISTRATIVE_ROLES } from "@/lib/roles";

// Finalisation (part of Final review) and Bill (now done together with printing) are no longer stages
// of their own. The values stay in the database only for old history rows, so they are left out of the
// stages a job moves through.
const OLD_STAGES: readonly AuditStage[] = ["FINALISATION", "BILL"];
export const STAGES: readonly AuditStage[] = Object.values(AuditStage).filter((stage) => !OLD_STAGES.includes(stage));

export const STAGE_LABELS: Record<AuditStage, string> = {
  DOCUMENTS_RECEIVED: "1. Documents received",
  PRE_AUDIT: "2. Pre-audit",
  READY: "3. Ready",
  IN_PROGRESS: "4. In progress",
  MANAGER_REVIEW: "5. Manager review",
  PARTNER_REVIEW: "6. Partner review",
  CLEAR_REVIEW: "7. Clear review",
  FINAL_REVIEW: "8. Final review and finalisation",
  FINALISATION: "Finalised (old stage)",
  PRINTING: "9. Printing and billing",
  BILL: "Billing (old stage)",
  DESPATCH: "10. Completed",
};

// The last stage is a closing step. At Printing and billing, Audit Admin prints the report and Admin
// raises the bill, in either order. When both are done the job is complete (the last stage keeps the old
// DESPATCH value in the database). Despatch is no longer a step: the person in charge may record the date
// the report went out, but nothing waits for it.
export const CLOSING_STAGES: readonly AuditStage[] = ["PRINTING", "BILL"];
export const PRINTING_ROLES: readonly Role[] = ["AUDIT_ADMIN_ASSISTANT", ...AUDIT_ADMINISTRATIVE_ROLES];
export const BILLING_ROLES: readonly Role[] = ["ADMIN"];

export type ClosingStep = "PRINTING" | "BILL";
export const CLOSING_STEPS: readonly ClosingStep[] = ["PRINTING", "BILL"];
export const CLOSING_STEP_ROLES: Record<ClosingStep, readonly Role[]> = { PRINTING: PRINTING_ROLES, BILL: BILLING_ROLES };
export const CLOSING_STEP_LABELS: Record<ClosingStep, { title: string; button: string; dateLabel: string; done: string }> = {
  PRINTING: { title: "Printing", button: "Printing done", dateLabel: "Date printed", done: "Printed" },
  BILL: { title: "Billing", button: "Bill raised", dateLabel: "Date billed", done: "Billed" },
};

// Master Admin can do a closing step when the person who normally does it cannot (a stuck job, a bug).
export const canDoClosingStep = (role: Role, step: ClosingStep): boolean => CLOSING_STEP_ROLES[step].includes(role) || role === "MASTER_ADMIN";

// A Master Admin doing a closing step for the person who normally does it is a rescue, and needs a reason.
export const isClosingRescue = (role: Role, step: ClosingStep): boolean => role === "MASTER_ADMIN" && !CLOSING_STEP_ROLES[step].includes(role);

type ClosingDates = { printedAt: Date | null; billedAt: Date | null };
export const closingStepDone = (step: ClosingStep, job: ClosingDates): boolean =>
  step === "PRINTING" ? job.printedAt !== null : job.billedAt !== null;
// The steps still to do at Printing and billing.
export const pendingClosingSteps = (job: ClosingDates): ClosingStep[] => CLOSING_STEPS.filter((step) => !closingStepDone(step, job));
// The steps this person may still do.
export const closingStepsFor = (role: Role, job: ClosingDates): ClosingStep[] =>
  pendingClosingSteps(job).filter((step) => CLOSING_STEP_ROLES[step].includes(role));

// Secretarial records two dates on the job: the auditor's report and XBRL copy acknowledged, and the MBRS submitted. Normally this
// follows printing, with the XBRL the auditor generated. The dates can be recorded from Printing and billing
// onwards; Secretarial is told when printing is done.
export const SECRETARIAL_ROLES: readonly Role[] = ["SECRETARIAL", "SECRETARIAL_ASSISTANT"];
export type SecretarialStep = "ACKNOWLEDGE" | "MBRS";
export const SECRETARIAL_STEPS: readonly SecretarialStep[] = ["ACKNOWLEDGE", "MBRS"];
export const SECRETARIAL_STEP_LABELS: Record<SecretarialStep, { title: string; button: string; dateLabel: string; done: string; todo: string }> = {
  ACKNOWLEDGE: { title: "Report and XBRL acknowledged", button: "Report and XBRL acknowledged", dateLabel: "Date acknowledged", done: "Acknowledged", todo: "Acknowledge the report and XBRL" },
  MBRS: { title: "MBRS", button: "MBRS submitted", dateLabel: "Date submitted", done: "Submitted", todo: "Submit the MBRS" },
};
type SecretarialDates = { reportAcknowledgedAt: Date | null; mbrsSubmittedAt: Date | null };
export const secretarialStepDone = (step: SecretarialStep, job: SecretarialDates): boolean =>
  step === "ACKNOWLEDGE" ? job.reportAcknowledgedAt !== null : job.mbrsSubmittedAt !== null;
export const pendingSecretarialSteps = (job: SecretarialDates): SecretarialStep[] =>
  SECRETARIAL_STEPS.filter((step) => !secretarialStepDone(step, job));
// Secretarial can record these as soon as the audit reaches Final review and finalisation.
export const SECRETARIAL_STAGES: readonly AuditStage[] = ["FINAL_REVIEW", "FINALISATION", "PRINTING", "BILL", "DESPATCH"];

// An audit job is complete once printing and billing are done. Anything earlier is open work.
export const openAuditJobWhere: Prisma.AuditJobWhereInput = {
  OR: [{ stage: null }, { stage: { notIn: ["DESPATCH", "FINALISATION"] } }],
};

export function stageLabel(stage: AuditStage | null): string {
  return stage ? STAGE_LABELS[stage] : "Not started";
}

export function nextStage(current: AuditStage | null): AuditStage | null {
  if (current === null) return STAGES[0];
  if (current === "FINALISATION" || current === "BILL") return null;
  return STAGES[STAGES.indexOf(current) + 1] ?? null;
}

const STAFF_LABEL = "Junior, Senior or Audit Administrative";
const AUDIT_ADMIN: readonly Role[] = ["AUDIT_ADMIN_ASSISTANT", ...AUDIT_ADMINISTRATIVE_ROLES];

// WORKFLOW.md §4: who works each stage, and so may move a job on from it.
// Starting a job (documents received) is Audit Admin or Junior/Senior.
const MOVES_FROM: Record<AuditStage | "START", { roles: readonly Role[]; label: string }> = {
  START: { roles: [...AUDIT_ADMIN, ...OPERATIONAL_ROLES], label: "Audit Admin, Junior or Senior" },
  DOCUMENTS_RECEIVED: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  PRE_AUDIT: { roles: ["PARTNER", ...MANAGER_ROLES], label: "the client's Partner or a signing partner (sign-off)" },
  READY: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  IN_PROGRESS: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  MANAGER_REVIEW: { roles: MANAGER_ROLES, label: "the client's Manager" },
  PARTNER_REVIEW: { roles: ["PARTNER"], label: "the client's Partner or a signing partner" },
  CLEAR_REVIEW: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  FINAL_REVIEW: { roles: MANAGER_ROLES, label: "the client's Manager" },
  FINALISATION: { roles: [], label: "nobody (an old stage)" },
  PRINTING: { roles: [...PRINTING_ROLES, ...BILLING_ROLES], label: "Audit Admin and Admin" },
  BILL: { roles: [], label: "nobody (an old stage)" },
  DESPATCH: { roles: [], label: "nobody (the audit is complete)" },
};

const MASTER_ADMIN_MOVES: readonly (AuditStage | null)[] = [null, "DOCUMENTS_RECEIVED", "READY", "IN_PROGRESS", "CLEAR_REVIEW"];

// WORKFLOW.md §7: completing a review stage needs a review note.
export function needsReviewNote(current: AuditStage | null): boolean {
  return current === "MANAGER_REVIEW" || current === "PARTNER_REVIEW";
}

type Viewer = { id: string; role: Role };
type JobPeople = {
  managerId: string | null;
  // Joint Managers of the company, where the caller has loaded them. They count as the client's Manager.
  jointManagerIds?: string[];
  partnerId: string | null;
  signingPartnerIds: string[];
  // The Partner has handed this job's pre-audit approval to the Manager.
  preAuditDelegated?: boolean;
  seniorId?: string | null;
  assignedStaffIds?: string[];
};

// A Master Admin moving a job on for the staff who normally would is a rescue, and needs a reason.
export const isStageRescue = (role: Role, current: AuditStage | null): boolean =>
  role === "MASTER_ADMIN" && MASTER_ADMIN_MOVES.includes(current) && !MOVES_FROM[current ?? "START"].roles.includes(role);

export type MoveCheck = { ok: true; to: AuditStage } | { ok: false; reason: string };

// Whether the viewer may move the job on to the next stage, and why not.
// Visibility of the client is checked separately.
export function checkStageMove(viewer: Viewer, current: AuditStage | null, people: JobPeople): MoveCheck {
  const to = nextStage(current);
  if (!to) return { ok: false, reason: "This audit is at the last stage." };

  // Printing and billing are finished one by one (Audit Admin, Admin); the job moves on by itself.
  if (current === "PRINTING") {
    return { ok: false, reason: "Audit Admin finishes the printing and Admin the billing. The job moves on when both are done." };
  }

  // Master Admin can move a job along its working stages when the staff cannot. Review and sign-off stages stay with the reviewer.
  if (viewer.role === "MASTER_ADMIN" && MASTER_ADMIN_MOVES.includes(current)) return { ok: true, to };

  const rule = MOVES_FROM[current ?? "START"];
  const reason = `Only ${rule.label} can move this job on from ${stageLabel(current)}.`;
  if (!rule.roles.includes(viewer.role)) return { ok: false, reason };
  // Audit Admin may start any audit (documents received); beyond that only one it is assigned to.
  if (
    current !== null &&
    AUDIT_ADMINISTRATIVE_ROLES.includes(viewer.role) &&
    people.seniorId !== viewer.id &&
    !people.assignedStaffIds?.includes(viewer.id)
  ) {
    return { ok: false, reason: "You can only move this audit on if you are assigned to the client." };
  }
  // The Manager may sign off the pre-audit only when the Partner has handed that job over.
  if (current === "PRE_AUDIT" && MANAGER_ROLES.includes(viewer.role)) {
    if (!isManagerOf(viewer.id, people)) return { ok: false, reason };
    if (!people.preAuditDelegated) {
      return { ok: false, reason: "The Partner signs off the pre-audit. The Partner can hand it to the Manager for this job." };
    }
  }
  if (current === "MANAGER_REVIEW" || current === "FINAL_REVIEW") {
    if (!isManagerOf(viewer.id, people)) return { ok: false, reason };
  }
  // The pre-audit is approved by the Partner or, when the Partner prefers not to look, the client's Manager.
  if (current === "PARTNER_REVIEW" || (current === "PRE_AUDIT" && viewer.role === "PARTNER")) {
    if (people.partnerId !== viewer.id && !people.signingPartnerIds.includes(viewer.id)) return { ok: false, reason };
  }
  return { ok: true, to };
}

export type StageWorker = "STAFF" | "MANAGER" | "PARTNER" | "ADMIN";

// Who must act while a job sits at `current` (null = not started).
export function stageWorker(current: AuditStage | null): StageWorker | null {
  if (current === "MANAGER_REVIEW" || current === "FINAL_REVIEW") return "MANAGER";
  if (current === "PARTNER_REVIEW" || current === "PRE_AUDIT") return "PARTNER";
  if (current === "PRINTING" || current === "BILL") return "ADMIN";
  if (current === "DESPATCH") return null; // complete
  return MOVES_FROM[current ?? "START"].roles.includes("SENIOR_1") ? "STAFF" : null;
}
