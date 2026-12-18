"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { markNoticeRead, postNotice, removeNotice } from "@/lib/notices/service";

export async function postNoticeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await postNotice(actor, { text: formData.get("text") ?? undefined, endsOn: formData.get("endsOn") ?? undefined });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function removeNoticeAction(noticeId: string): Promise<void> {
  const actor = await requireStaff();
  await removeNotice(actor, noticeId);
  revalidatePath("/", "layout");
}

export async function markNoticeReadAction(noticeId: string): Promise<void> {
  const actor = await requireStaff();
  await markNoticeRead(actor.id, noticeId);
  revalidatePath("/", "layout");
}
