"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { savePlan, withdrawPlan } from "@/lib/planning/plans";

// A plan is a note for the future. Saving or withdrawing one changes no live team, job or access.
export async function savePlanAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await savePlan(actor, clientId, {
    periodEnd: formData.get("periodEnd"),
    seniorId: formData.get("seniorId"),
    assignedStaffIds: formData.getAll("assignedStaffIds").map(String),
    note: formData.get("note"),
    expectedPlanId: formData.get("expectedPlanId"),
  });
  if (result.ok) revalidatePath("/open-jobs");
  return result;
}

// The two trailing arguments are the form-action state and data, which this action does not need.
export async function withdrawPlanAction(planId: string, ...rest: [FormState, FormData]): Promise<FormState> {
  void rest;
  const actor = await requireStaff();
  const result = await withdrawPlan(actor, planId);
  if (result.ok) revalidatePath("/open-jobs");
  return result;
}
