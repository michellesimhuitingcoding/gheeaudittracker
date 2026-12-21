"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import { addTaxDocument, removeTaxDocument } from "@/lib/tax/documents";
import { recordTaxDespatch, recordTaxNoDespatch } from "@/lib/jobs/despatch";
import { setTaxJobBudget } from "@/lib/timecost/service";
import type { FormState } from "@/lib/form-state";
import {
  dueDateFormValues,
  formEFormValues,
  revisionAnswerFormValues,
  taxExtrasFormValues,
  taxStageFormValues,
} from "@/lib/tax/schema";
import {
  answerRevisionReminder,
  completeTaxAdminStep,
  moveTaxStage,
  confirmBasisPeriod,
  openFormEJobs,
  reconcileFormC,
  startEarlyFormC,
  resetTaxDueDate,
  setFormEFields,
  setSubmittedDate,
  setTaxPaidDate,
  setTaxDueDate,
  setTaxExtras,
} from "@/lib/tax/service";

const refresh = () => revalidatePath("/", "layout");

export async function moveTaxStageAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await moveTaxStage(actor, jobId, taxStageFormValues(formData));
  if (result.ok) refresh();
  return result;
}

export async function setTaxDueDateAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setTaxDueDate(actor, jobId, dueDateFormValues(formData));
  if (result.ok) refresh();
  return result;
}

export async function resetTaxDueDateAction(jobId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await resetTaxDueDate(actor, jobId);
  if (result.ok) refresh();
  return result;
}

export async function setTaxExtrasAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setTaxExtras(actor, jobId, taxExtrasFormValues(formData));
  if (result.ok) refresh();
  return result;
}

export async function setFormEFieldsAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setFormEFields(actor, clientId, formEFormValues(formData));
  if (result.ok) refresh();
  return result;
}

export async function openFormEJobsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await openFormEJobs(actor, Number(formData.get("year")));
  if (result.ok) refresh();
  return result;
}

export async function answerRevisionAction(reminderId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await answerRevisionReminder(actor, reminderId, revisionAnswerFormValues(formData));
  if (result.ok) refresh();
  return result;
}


const formText = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : undefined;
};

export async function setTaxJobBudgetAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setTaxJobBudget(actor, jobId, {
    budgetHours: formText(formData, "budgetHours"),
    budgetCost: formText(formData, "budgetCost"),
  });
  if (result.ok) refresh();
  return result;
}

export async function completeTaxAdminStepAction(
  jobId: string,
  fromStage: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff();
  const date = formData.get("date");
  const result = await completeTaxAdminStep(actor, jobId, fromStage, typeof date === "string" ? date : undefined, { reason: formData.get("reason"), invoiceNo: formData.get("invoiceNo") });
  if (result.ok) refresh();
  return result;
}

export async function recordTaxDespatchAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const date = formData.get("date");
  const method = formData.get("method");
  const result = await recordTaxDespatch(actor, jobId, { date: typeof date === "string" ? date : undefined, method: typeof method === "string" ? method : undefined });
  if (result.ok) refresh();
  return result;
}

export async function recordTaxNoDespatchAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const note = formData.get("note");
  const result = await recordTaxNoDespatch(actor, jobId, { note: typeof note === "string" ? note : undefined });
  if (result.ok) refresh();
  return result;
}

export async function addTaxDocumentAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const input = { name: formData.get("name") ?? undefined, receivedOn: formData.get("receivedOn") ?? undefined };
  const result = await addTaxDocument(actor, jobId, input);
  if (result.ok) refresh();
  return result;
}

export async function removeTaxDocumentAction(documentId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await removeTaxDocument(actor, documentId);
  if (result.ok) refresh();
  return result;
}

export async function setSubmittedDateAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setSubmittedDate(actor, jobId, formData.get("date"));
  if (result.ok) refresh();
  return result;
}

export async function setTaxPaidDateAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setTaxPaidDate(actor, jobId, formData.get("date"));
  if (result.ok) refresh();
  return result;
}

export async function startEarlyFormCAction(auditJobId: string, ...rest: [FormState, FormData]): Promise<FormState> {
  void rest;
  const actor = await requireStaff();
  const result = await startEarlyFormC(actor, auditJobId);
  if (result.ok) refresh();
  return result;
}

export async function reconcileFormCAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await reconcileFormC(actor, jobId, formData.get("note"));
  if (result.ok) refresh();
  return result;
}

export async function confirmBasisPeriodAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const field = (name: string) => (typeof formData.get(name) === "string" ? (formData.get(name) as string) : "");
  const result = await confirmBasisPeriod(actor, jobId, { note: field("note"), start: field("start"), end: field("end"), ya: field("ya") });
  if (result.ok) refresh();
  return result;
}
