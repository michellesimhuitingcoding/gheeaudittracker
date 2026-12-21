"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { markPlanReady, savePlan, withdrawPlan } from "@/lib/planning/plans";
import { runRollover, setRolloverSuppressed } from "@/lib/planning/run";
import type { Service } from "@/lib/planning/rollover";

// A plan is a note for the future. Saving or withdrawing one changes no live team, job or access.
export async function savePlanAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await savePlan(actor, clientId, {
    periodEnd: formData.get("periodEnd"),
    seniorId: formData.get("seniorId"),
    assignedStaffIds: formData.getAll("assignedStaffIds").map(String),
    note: formData.get("note"),
    expectedPlanId: formData.get("expectedPlanId"),
    status: formData.get("status"),
  });
  if (result.ok) revalidatePath("/open-jobs");
  return result;
}

// The two trailing arguments are the form-action state and data, which these actions do not need.
// `replacementKey` is what the screen showed would take over; the server refuses if that has changed.
export async function withdrawPlanAction(planId: string, replacementKey: string, ...rest: [FormState, FormData]): Promise<FormState> {
  void rest;
  const actor = await requireStaff();
  const result = await withdrawPlan(actor, planId, replacementKey);
  if (result.ok) revalidatePath("/open-jobs");
  return result;
}

export async function markPlanReadyAction(planId: string, ...rest: [FormState, FormData]): Promise<FormState> {
  void rest;
  const actor = await requireStaff();
  const result = await markPlanReady(actor, planId);
  if (result.ok) revalidatePath("/open-jobs");
  return result;
}

export async function suppressRolloverAction(clientId: string, periodEnd: string, service: Service, suppressed: boolean, ...rest: [FormState, FormData]): Promise<FormState> {
  void rest;
  const actor = await requireStaff();
  const result = await setRolloverSuppressed(actor, clientId, periodEnd, service, suppressed);
  if (result.ok) revalidatePath("/open-jobs");
  return result;
}

// Master Admin only. Does nothing while Settings has no rollover date.
export async function runRolloverAction(...rest: [FormState, FormData]): Promise<FormState> {
  void rest;
  const actor = await requireStaff();
  if (actor.role !== "MASTER_ADMIN") return { ok: false, error: "Only the Master Admin runs rollover." };
  const result = await runRollover({ startedById: actor.id });
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath("/open-jobs");
  const r = result.run;
  return { ok: true, message: `Run finished: ${r.opened} opened, ${r.held} held for a decision, ${r.skipped} skipped, ${r.failed} failed.${r.stopped ? " Rollover was switched off, so the run stopped early." : ""}${r.recoveredRunId ? " An earlier interrupted run was recovered." : ""}` };
}
