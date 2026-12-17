"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { FLAG_KEYS, NUMBER_KEYS } from "@/lib/settings/schema";
import { saveSettings } from "@/lib/settings/service";

export async function saveSettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await saveSettings(actor, {
    ...Object.fromEntries(NUMBER_KEYS.map((key) => [key, formData.get(key)])),
    ...Object.fromEntries(FLAG_KEYS.map((key) => [key, formData.get(key) !== null])),
    overdueEveryDays: formData.get("overdueEveryDays"),
  });
  if (result.ok) revalidatePath("/settings");
  return result;
}
