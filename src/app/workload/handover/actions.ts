"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { reassignLeaver } from "@/lib/staff/handover";

export async function reassignLeaverAction(leaverId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await reassignLeaver(actor, {
    leaverId,
    replacementId: formData.get("replacementId"),
    clientIds: formData.getAll("clientIds").map(String),
    moveOlderJobs: formData.get("moveOlderJobs"),
  });
  if (result.ok) {
    revalidatePath("/workload/handover");
    revalidatePath("/workload");
  }
  return result;
}
