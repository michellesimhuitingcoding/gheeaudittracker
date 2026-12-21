"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import { removeTaxExtension, saveTaxExtension } from "@/lib/tax/extensions";
import type { FormState } from "@/lib/form-state";
import { FLAG_KEYS, NUMBER_KEYS } from "@/lib/settings/schema";
import { saveSettings } from "@/lib/settings/service";

export async function saveSettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await saveSettings(actor, {
    ...Object.fromEntries(NUMBER_KEYS.map((key) => [key, formData.get(key)])),
    ...Object.fromEntries(FLAG_KEYS.map((key) => [key, formData.get(key) !== null])),
    overdueEveryDays: formData.get("overdueEveryDays"),
    rolloverActivationDate: formData.get("rolloverActivationDate") ?? "",
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function saveTaxExtensionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await saveTaxExtension(actor, {
    form: formData.get("form") ?? undefined,
    originalDue: formData.get("originalDue") ?? undefined,
    newDue: formData.get("newDue") ?? undefined,
    reason: formData.get("reason") ?? undefined,
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function removeTaxExtensionAction(id: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await removeTaxExtension(actor, id);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
