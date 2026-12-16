"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { quickUpdate } from "@/lib/quick-update/service";

export async function quickUpdateAction(
  kind: "audit" | "tax",
  id: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff();
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : undefined;
  };
  const result = await quickUpdate(actor, { kind, id }, { note: text("note"), hours: text("hours") });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
