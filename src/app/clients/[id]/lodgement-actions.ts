"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { saveLodgement } from "@/lib/lodgement/service";

export async function saveLodgementAction(clientId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireStaff();
  const result = await saveLodgement(viewer, clientId, Object.fromEntries(formData));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
