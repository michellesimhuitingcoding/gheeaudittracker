"use server";

import { revalidatePath } from "next/cache";
import { recordCount, setClientCounts } from "@/lib/counts/service";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { decideExtension, requestExtension } from "@/lib/jobs/extension";
import { removeSsmExtension, saveSsmExtension } from "@/lib/ssm/service";

const done = (result: Exclude<FormState, null>) => {
  if (result.ok) revalidatePath("/", "layout");
  return result;
};

export async function setClientCountsAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return done(await setClientCounts(actor, clientId, formData.getAll("counts").map(String)));
}

export async function recordCountAction(jobId: string, kind: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return done(await recordCount(actor, jobId, kind, formData.get("countedOn")));
}

export async function requestExtensionAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const input = { preAuditDeadline: formData.get("preAuditDeadline") ?? undefined, reason: formData.get("reason") ?? undefined };
  return done(await requestExtension(actor, jobId, input));
}

export async function decideExtensionAction(requestId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return done(await decideExtension(actor, requestId, formData.get("decision") === "approve", formData.get("note")));
}

export async function saveSsmExtensionAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const input = { filing: formData.get("filing") ?? undefined, newDue: formData.get("newDue") ?? undefined, reason: formData.get("reason") ?? undefined };
  return done(await saveSsmExtension(actor, clientId, input));
}

export async function removeSsmExtensionAction(id: string): Promise<FormState> {
  const actor = await requireStaff();
  return done(await removeSsmExtension(actor, id));
}
