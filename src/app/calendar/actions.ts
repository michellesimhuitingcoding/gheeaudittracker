"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import { addFirmDeadline, removeFirmDeadline } from "@/lib/firm-deadlines";
import type { FormState } from "@/lib/form-state";

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : undefined;
};

export async function addFirmDeadlineAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await addFirmDeadline(actor, { date: text(formData, "date"), title: text(formData, "title") });
  if (result.ok) revalidatePath("/calendar");
  return result;
}

export async function removeFirmDeadlineAction(id: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await removeFirmDeadline(actor, id);
  if (result.ok) revalidatePath("/calendar");
  return result;
}
