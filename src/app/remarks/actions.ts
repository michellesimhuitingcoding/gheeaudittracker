"use server";

import { refresh } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { addRemark, requestRemark } from "@/lib/remarks/service";

export async function requestRemarkAction(clientId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await requestRemark(actor, clientId);
  if (result.ok) refresh();
  return result;
}

export async function addRemarkAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await addRemark(actor, clientId, formData.get("body") ?? undefined);
  if (result.ok) refresh();
  return result;
}
