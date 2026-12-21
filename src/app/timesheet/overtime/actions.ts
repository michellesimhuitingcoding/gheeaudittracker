"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { recordOtClaimCheck } from "@/lib/timesheet/overtime";

export async function checkOtClaimAction(subjectId: string, month: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await recordOtClaimCheck(actor, subjectId, month, { claimedHours: formData.get("claimedHours"), claimRef: formData.get("claimRef"), note: formData.get("note"), fingerprint: formData.get("fingerprint"), revisionReason: formData.get("revisionReason") });
  if (result.ok) revalidatePath("/timesheet/overtime");
  return result;
}
