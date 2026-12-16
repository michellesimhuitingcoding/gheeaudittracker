import type { Prisma } from "@/generated/prisma/client";
import { AuditStage, type Role } from "@/generated/prisma/enums";
import { MANAGER_ROLES, OPERATIONAL_ROLES } from "@/lib/roles";

// Finalisation is no longer a stage of its own (it is part of Final review). The value stays in the
// database only for old history rows, so it is left out of the stages a job moves through.
export const STAGES: readonly AuditStage[] = Object.values(AuditStage).filter((stage) => stage !== "FINALISATION");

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
  PRINTING: "9. Send for printing",
  BILL: "10. Bill",
  DESPATCH: "11. Client sign and despatch",
};

// The last three stages are closing steps. Audit Admin prints the report and Admin raises the bill;
// at the last stage the person in charge records that the signed report went out to the client.
export const CLOSING_STAGES: readonly AuditStage[] = ["PRINTING", "BILL", "DESPATCH"];
export const ADMIN_STEP_STAGES: readonly AuditStage[] = ["PRINTING", "BILL"];
export const PRINTING_ROLES: readonly Role[] = ["AUDIT_ADMIN_ASSISTANT", "AUDIT_ADMIN_MANAGER"];
export const BILLING_ROLES: readonly Role[] = ["ADMIN"];

// Who does the closing step at `stage` (empty for every other stage).
export const adminRolesFor = (stage: AuditStage | null): readonly Role[] =>
  stage === "PRINTING" ? PRINTING_ROLES : stage === "BILL" ? BILLING_ROLES : [];

// A job is finished once its report has been despatched. Anything earlier is open work.
export const openAuditJobWhere: Prisma.AuditJobWhereInput = {
  OR: [{ stage: null }, { stage: { notIn: ["DESPATCH", "FINALISATION"] } }, { stage: "DESPATCH", despatchedAt: null }],
};

export function stageLabel(stage: AuditStage | null): string {
  return stage ? STAGE_LABELS[stage] : "Not started";
}

export function nextStage(current: AuditStage | null): AuditStage | null {
  if (current === null) return STAGES[0];
  if (current === "FINALISATION") return null;
  return STAGES[STAGES.indexOf(current) + 1] ?? null;
}

const STAFF_LABEL = "Junior, Senior or Audit Administrative";
const AUDIT_ADMIN: readonly Role[] = ["AUDIT_ADMIN_ASSISTANT", "AUDIT_ADMIN_MANAGER"];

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
  PRINTING: { roles: PRINTING_ROLES, label: "Audit Admin" },
  BILL: { roles: BILLING_ROLES, label: "Admin" },
  DESPATCH: { roles: [], label: "nobody (the person in charge records the despatch)" },
};

// WORKFLOW.md §7: completing a review stage needs a review note.
export function needsReviewNote(current: AuditStage | null): boolean {
  return current === "MANAGER_REVIEW" || current === "PARTNER_REVIEW";
}

type Viewer = { id: string; role: Role };
type JobPeople = {
  managerId: string | null;
  partnerId: string | null;
  signingPartnerIds: string[];
  // The Partner has handed this job's pre-audit approval to the Manager.
  preAuditDelegated?: boolean;
};

export type MoveCheck = { ok: true; to: AuditStage } | { ok: false; reason: string };

// Whether the viewer may move the job on to the next stage, and why not.
// Visibility of the client is checked separately.
export function checkStageMove(viewer: Viewer, current: AuditStage | null, people: JobPeople): MoveCheck {
  const to = nextStage(current);
  if (!to) return { ok: false, reason: "This audit is at the last stage." };

  const rule = MOVES_FROM[current ?? "START"];
  const reason = `Only ${rule.label} can move this job on from ${stageLabel(current)}.`;
  if (!rule.roles.includes(viewer.role)) return { ok: false, reason };
  // The Manager may sign off the pre-audit only when the Partner has handed that job over.
  if (current === "PRE_AUDIT" && MANAGER_ROLES.includes(viewer.role)) {
    if (people.managerId !== viewer.id) return { ok: false, reason };
    if (!people.preAuditDelegated) {
      return { ok: false, reason: "The Partner signs off the pre-audit. The Partner can hand it to the Manager for this job." };
    }
  }
  if (current === "MANAGER_REVIEW" || current === "FINAL_REVIEW") {
    if (people.managerId !== viewer.id) return { ok: false, reason };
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
  if (current === "DESPATCH") return "STAFF"; // the person in charge confirms the despatch
  return MOVES_FROM[current ?? "START"].roles.includes("SENIOR_1") ? "STAFF" : null;
}
