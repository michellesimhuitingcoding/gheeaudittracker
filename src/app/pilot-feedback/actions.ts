"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { setPilotMode, submitFeedback, updateFeedback } from "@/lib/pilot/feedback";

export async function submitFeedbackAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const r = await submitFeedback(actor, Object.fromEntries(["clientKey", "page", "category", "impact", "whatHappened", "expected", "rating"].map((k) => [k, formData.get(k)])));
  if (!r.ok) return r;
  revalidatePath("/pilot-feedback");
  return { ok: true, message: r.duplicate ? "Already received. Thank you, nothing was added twice." : "Thank you. Your feedback was saved." };
}

export async function updateFeedbackAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const r = await updateFeedback(actor, String(formData.get("id") ?? ""), { status: formData.get("status"), resolutionNote: formData.get("resolutionNote"), fixReference: formData.get("fixReference") });
  if (!r.ok) return r;
  revalidatePath("/pilot-feedback");
  return { ok: true, message: "Saved." };
}

export async function setPilotModeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const r = await setPilotMode(actor, { enabled: formData.get("enabled") !== null, reviewerIds: formData.getAll("reviewerIds") });
  if (!r.ok) return r;
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved." };
}
