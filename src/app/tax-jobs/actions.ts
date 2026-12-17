"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import { teamFormValues } from "@/lib/clients/team";
import { addTaxDocument, removeTaxDocument } from "@/lib/tax/documents";
import { recordTaxDespatch } from "@/lib/jobs/despatch";
import { setTaxJobBudget } from "@/lib/timecost/service";
import { advanceTaxTimesheetLock } from "@/lib/timesheet/service";
import type { FormState } from "@/lib/form-state";
import {
  createTaxJobFormValues,
  dueDateFormValues,
  formEFormValues,
  revisionAnswerFormValues,
  revisionDateFormValues,
  taxExtrasFormValues,
  taxStageFormValues,
} from "@/lib/tax/schema";
import {
  answerRevisionReminder,
  completeTaxAdminStep,
  createTaxJob,
  moveTaxStage,
  openFormEJobs,
  resetTaxDueDate,
  setFormEFields,
  setRevisionDueDate,
  setTaxDocsReceived,
  setSubmittedDate,
  setTaxDueDate,
  setTaxExtras,
} from "@/lib/tax/service";

const refresh = () => revalidatePath("/", "layout");

export async function createTaxJobAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await createTaxJob(actor, clientId, { ...createTaxJobFormValues(formData), ...teamFormValues(formData) });
  if (result.ok) refresh();
  return result;
}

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

export async function setRevisionDateAction(reminderId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setRevisionDueDate(actor, reminderId, revisionDateFormValues(formData));
  if (result.ok) refresh();
  return result;
}

export async function setTaxDocsReceivedAction(jobId: string, received: boolean): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setTaxDocsReceived(actor, jobId, received);
  if (result.ok) refresh();
  return result;
}

export async function advanceTaxTimesheetLockAction(jobId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await advanceTaxTimesheetLock(actor, jobId);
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
  const result = await completeTaxAdminStep(actor, jobId, fromStage, typeof date === "string" ? date : undefined);
  if (result.ok) refresh();
  return result;
}

export async function recordTaxDespatchAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const date = formData.get("date");
  const result = await recordTaxDespatch(actor, jobId, { date: typeof date === "string" ? date : undefined });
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
