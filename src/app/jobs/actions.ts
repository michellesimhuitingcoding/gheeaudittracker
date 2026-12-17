"use server";

import { revalidatePath } from "next/cache";
import { checkIn, checkInTaxJob } from "@/lib/checkin/service";
import { requireStaff } from "@/lib/current-staff";
import { teamFormValues } from "@/lib/clients/team";
import type { FormState } from "@/lib/form-state";
import { confirmPreAuditDeadline } from "@/lib/jobs/deadline";
import { stageChangeFormValues } from "@/lib/jobs/schema";
import { recordDespatch } from "@/lib/jobs/despatch";
import { delegatePreAudit } from "@/lib/jobs/preaudit-delegation";
import { answerQuery, closeQuery, raiseQuery } from "@/lib/jobs/queries";
import { archiveAudit, recordMitrs, recordXbrl } from "@/lib/jobs/completion";
import { addAuditDocument, removeAuditDocument } from "@/lib/jobs/documents";
import { completeSecretarialStep } from "@/lib/jobs/secretarial";
import { completeAdminStep, createAuditJob, moveAuditStage } from "@/lib/jobs/service";
import { formText } from "@/lib/timecost/schema";
import { setJobBudget } from "@/lib/timecost/service";
import { assignJobTeam } from "@/lib/jobs/team";
import { markTimeBilled, sendBillFigure, setTimeLock, type BillingTarget } from "@/lib/timesheet/billing";
import { advanceTimesheetLock } from "@/lib/timesheet/service";

export async function createAuditJobAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await createAuditJob(actor, clientId, { year: formData.get("year"), ...teamFormValues(formData) });
  if (result.ok) revalidatePath(`/clients/${clientId}`);
  return result;
}

export async function moveAuditStageAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await moveAuditStage(actor, jobId, stageChangeFormValues(formData));
  if (result.ok) {
    // The drawer opens over several pages, so refresh them all.
    revalidatePath("/", "layout");
  }
  return result;
}

export async function checkInAction(jobId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await checkIn(actor, jobId);
  if (result.ok) {
    revalidatePath(`/jobs/${jobId}`);
    revalidatePath("/clients", "layout");
  }
  return result;
}

export async function confirmPreAuditDeadlineAction(
  jobId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff();
  const result = await confirmPreAuditDeadline(actor, jobId, { preAuditDeadline: formData.get("preAuditDeadline") });
  if (result.ok) {
    revalidatePath(`/jobs/${jobId}`);
    revalidatePath("/calendar");
  }
  return result;
}

export async function setJobBudgetAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setJobBudget(actor, jobId, {
    budgetHours: formText(formData, "budgetHours"),
    budgetCost: formText(formData, "budgetCost"),
  });
  if (result.ok) revalidatePath(`/jobs/${jobId}`);
  return result;
}

export async function advanceTimesheetLockAction(jobId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await advanceTimesheetLock(actor, jobId);
  if (result.ok) {
    revalidatePath(`/jobs/${jobId}`);
    revalidatePath("/timesheet");
  }
  return result;
}

export async function completeAdminStepAction(
  jobId: string,
  fromStage: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff();
  const date = formData.get("date");
  const result = await completeAdminStep(actor, jobId, fromStage, typeof date === "string" ? date : undefined);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function raiseQueryAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await raiseQuery(actor, jobId, { question: formText(formData, "question") });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function answerQueryAction(queryId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await answerQuery(actor, queryId, { answer: formText(formData, "answer") });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function closeQueryAction(queryId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await closeQuery(actor, queryId);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function recordXbrlAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await recordXbrl(actor, jobId, formText(formData, "date"));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function archiveAuditAction(jobId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await archiveAudit(actor, jobId);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function recordMitrsAction(taxJobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await recordMitrs(actor, taxJobId, formText(formData, "date"), Number(formData.get("hours") ?? 0) || 0, String(formData.get("note") ?? ""));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function addAuditDocumentAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await addAuditDocument(actor, jobId, {
    name: formText(formData, "name"),
    receivedOn: formText(formData, "receivedOn"),
    isAccounts: formData.get("isAccounts") !== null,
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function removeAuditDocumentAction(documentId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await removeAuditDocument(actor, documentId);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function completeSecretarialStepAction(
  jobId: string,
  step: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff();
  const date = formData.get("date");
  const result = await completeSecretarialStep(actor, jobId, step, typeof date === "string" ? date : undefined);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function recordDespatchAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const date = formData.get("date");
  const result = await recordDespatch(actor, jobId, { date: typeof date === "string" ? date : undefined });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function delegatePreAuditAction(jobId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await delegatePreAudit(actor, jobId);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function checkInTaxAction(taxJobId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await checkInTaxJob(actor, taxJobId);
  if (result.ok) revalidatePath(`/tax-jobs/${taxJobId}`);
  return result;
}

export async function assignJobTeamAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await assignJobTeam(actor, { jobId }, teamFormValues(formData).team);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function markTimeBilledAction(billingId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await markTimeBilled(actor, billingId);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function assignTaxJobTeamAction(taxJobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await assignJobTeam(actor, { taxJobId }, teamFormValues(formData).team);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function setTimeLockAction(target: BillingTarget, locked: boolean): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setTimeLock(actor, target, locked);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function sendBillFigureAction(target: BillingTarget, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await sendBillFigure(actor, target, formData.get("amount"));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
