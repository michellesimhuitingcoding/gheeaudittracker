"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { TaxForm } from "@/generated/prisma/enums";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { GROUP_MAX, openGroup, undoOpenedJob } from "@/lib/jobs/group-open";

const payload = z.object({
  items: z.array(z.object({ clientId: z.string().min(1).max(50), year: z.number().int().min(2000).max(2100), periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), form: z.enum(TaxForm).nullable(), seniorId: z.string().max(50) })).max(GROUP_MAX),
  assignedStaffIds: z.array(z.string().min(1).max(50)).max(50),
  counts: z.array(z.string().max(20)).max(5),
});

export async function openGroupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  let parsed;
  try {
    parsed = payload.safeParse(JSON.parse(String(formData.get("payload") ?? "")));
  } catch {
    return { ok: false, error: "Tick the jobs to open." };
  }
  if (!parsed.success) return { ok: false, error: "Tick the jobs to open." };
  const result = await openGroup(actor, parsed.data);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function undoOpenedAction(kind: "audit" | "tax", jobId: string): Promise<FormState> {
  const actor = await requireStaff();
  const result = await undoOpenedJob(actor, kind, jobId);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
