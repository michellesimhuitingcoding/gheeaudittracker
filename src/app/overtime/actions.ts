"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { decideOvertimeClaim, submitOvertimeClaim } from "@/lib/overtime/service";

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : undefined;
};

export async function submitOvertimeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await submitOvertimeClaim(actor, { period: text(formData, "period"), managerId: text(formData, "managerId") });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function decideOvertimeAction(claimId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const decision = text(formData, "decision") === "return" ? "return" : "approve";
  const result = await decideOvertimeClaim(actor, claimId, decision, text(formData, "reason"));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
