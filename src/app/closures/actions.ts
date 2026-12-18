"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { closureDetailsFormValues, closureMoveFormValues, createClosureFormValues } from "@/lib/closures/schema";
import { createClosureCase, moveClosureStage, updateClosureDetails, withdrawClosure } from "@/lib/closures/service";

const refresh = () => revalidatePath("/", "layout");

export async function createClosureAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await createClosureCase(actor, createClosureFormValues(formData), { confirmOutstanding: formData.get("confirmOutstanding") === "on" });
  if (result.ok) refresh();
  return result;
}

export async function updateClosureDetailsAction(caseId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await updateClosureDetails(actor, caseId, closureDetailsFormValues(formData));
  if (result.ok) refresh();
  return result;
}

export async function moveClosureStageAction(caseId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await moveClosureStage(actor, caseId, closureMoveFormValues(formData));
  if (result.ok) refresh();
  return result;
}

export async function withdrawClosureAction(caseId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await withdrawClosure(actor, caseId, formData.get("reason"));
  if (result.ok) refresh();
  return result;
}
