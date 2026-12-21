import type { AuditStage, TaxStage } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";

// Early Form C drafting: the Form C may be started while the audit is still in Final review, using provisional figures.
// Before the Form C is approved or submitted, the preparer or Manager reconciles it to the final audit. The reconciliation
// carries a fingerprint of the facts it was made against. If any of them changes, it no longer counts and must be redone.
// Only jobs opened early are held to this. A Form C opened the usual way (at Printing) is untouched.

const ORDER: readonly AuditStage[] = ["DOCUMENTS_RECEIVED", "PRE_AUDIT", "READY", "IN_PROGRESS", "MANAGER_REVIEW", "PARTNER_REVIEW", "CLEAR_REVIEW", "FINAL_REVIEW", "FINALISATION", "PRINTING", "BILL", "DESPATCH"];
const rank = (stage: AuditStage | null) => (stage ? ORDER.indexOf(stage) : -1);

// Early drafting is allowed only during the audit's final review. (Finalisation and Bill are old stages that no job enters now; a job already there counts as final.)
export const EARLY_AUDIT_STAGES: readonly AuditStage[] = ["FINAL_REVIEW"];
const FINAL_STAGES: readonly AuditStage[] = ["FINALISATION", "PRINTING", "BILL", "DESPATCH"];
export const isAuditFinal = (stage: AuditStage | null): boolean => !!stage && FINAL_STAGES.includes(stage);

// Moves out of these Form C stages are the Manager's and Partner's approvals and the submission. They need a current reconciliation.
export const RECONCILED_BEFORE_LEAVING: readonly TaxStage[] = ["MANAGER_REVIEW", "PARTNER_REVIEW", "FINALISATION", "CLIENT_OK"];

type StampJob = { clientId: string; periodId: string | null; periodEnd: Date; year?: number };

export type SourceFacts = { auditId: string | null; final: boolean; backwardMoves: number; periodStart: string; periodEnd: string; salesRevisionId: string | null };
export const stampOf = (facts: SourceFacts): string => JSON.stringify([facts.auditId, facts.final, facts.backwardMoves, facts.periodStart, facts.periodEnd, facts.salesRevisionId]);

// The facts the reconciliation rests on, read now: the audit for the same period (and whether it is final, or has been sent back), the period's dates, and the latest annual sales revision.
export async function readSourceFacts(tx: Prisma.TransactionClient, job: StampJob): Promise<SourceFacts> {
  const end = job.periodEnd.toISOString().slice(0, 10);
  const audit = await tx.auditJob.findFirst({
    where: job.periodId ? { periodId: job.periodId } : { clientId: job.clientId, year: job.periodEnd.getUTCFullYear() },
    orderBy: { createdAt: "desc" },
    select: { id: true, stage: true, period: { select: { startsOn: true, endsOn: true } }, stageChanges: { select: { fromStage: true, toStage: true } } },
  });
  const sales = await tx.clientSalesRevision.findFirst({ where: { clientId: job.clientId, periodEnd: job.periodEnd }, orderBy: { revisionNo: "desc" }, select: { id: true } });
  const backward = audit ? audit.stageChanges.filter((row) => row.fromStage && rank(row.toStage) < rank(row.fromStage)).length : 0;
  return {
    auditId: audit?.id ?? null,
    final: isAuditFinal(audit?.stage ?? null),
    backwardMoves: backward,
    periodStart: audit?.period?.startsOn ? audit.period.startsOn.toISOString().slice(0, 10) : "",
    periodEnd: audit?.period?.endsOn ? audit.period.endsOn.toISOString().slice(0, 10) : end,
    salesRevisionId: sales?.id ?? null,
  };
}

export type ReconState = "NOT_NEEDED" | "NEEDED" | "VALID" | "STALE";
export function reconciliationState(job: { earlyDraftAt: Date | null; reconciledStamp: string | null }, current: SourceFacts): ReconState {
  if (!job.earlyDraftAt) return "NOT_NEEDED";
  if (!job.reconciledStamp) return "NEEDED";
  return job.reconciledStamp === stampOf(current) ? "VALID" : "STALE";
}

export const RECON_LABELS: Record<ReconState, string> = {
  NOT_NEEDED: "Not needed (opened after the audit was final)",
  NEEDED: "Not reconciled to the final audit yet",
  VALID: "Reconciled to the final audit",
  STALE: "Reconciliation out of date: the audit or its source figures changed after it was done",
};

export const reconciliationBlock = (state: ReconState, auditFinal: boolean): string | null => {
  if (state === "NOT_NEEDED" || state === "VALID") return null;
  if (!auditFinal) return "This Form C was drafted on provisional figures. It cannot be approved or submitted until the audit is final and the draft is reconciled to it.";
  return state === "STALE"
    ? "The audit or its source figures changed after the Form C was reconciled. Reconcile it to the final audit again before it moves on."
    : "Reconcile this Form C to the final audit before it moves on.";
};

// Enterprise and sole proprietor Form B: the preparer confirms, as part of handing the job over for Manager review, that the
// figures were reconciled to the books. It is a recorded confirmation inside the existing move. It adds no stage.
export const needsPrepReconciliation = (form: string, entityType: string, stage: TaxStage): boolean =>
  form === "FORM_B" && (entityType === "ENTERPRISE" || entityType === "INDIVIDUAL") && stage === "PREPARING";
