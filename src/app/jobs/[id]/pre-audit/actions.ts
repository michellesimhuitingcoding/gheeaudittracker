"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import {
  approvePreAudit,
  delegatePreAuditApproval,
  returnToManager,
  returnToPic,
  savePreAuditReview,
  savePreAuditSection,
  sendToPartner,
  submitPreAudit,
} from "@/lib/preaudit/service";

// The role and the person are re-read from the database inside every service call. The session only says who is asking.

// "documents.bank.status" posted as a field becomes { documents: { bank: { status } } } for the section being saved.
function nested(formData: FormData, prefix: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of formData.entries()) {
    if (typeof value !== "string" || !name.startsWith(`${prefix}.`)) continue;
    const path = name.slice(prefix.length + 1).split(".");
    let node = out;
    for (const part of path.slice(0, -1)) node = (node[part] ??= {}) as Record<string, unknown>;
    node[path[path.length - 1]] = value;
  }
  return out;
}
const done = (result: Exclude<FormState, null>, jobId: string) => {
  if (result.ok) revalidatePath(`/jobs/${jobId}`, "layout");
  return result;
};
const num = (formData: FormData) => Number(formData.get("version"));
const str = (formData: FormData, name: string) => (typeof formData.get(name) === "string" ? (formData.get(name) as string) : "");

export async function savePreAuditSectionAction(jobId: string, section: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return done(await savePreAuditSection(actor.id, jobId, num(formData), section, nested(formData, "v"), typeof formData.get("stamp") === "string" ? (formData.get("stamp") as string) : undefined), jobId);
}

export async function submitPreAuditAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return done(await submitPreAudit(actor.id, jobId, num(formData)), jobId);
}

export async function saveReviewAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const values = nested(formData, "r");
  values.blockingDocs = formData.getAll("r.blockingDocs").filter((value): value is string => typeof value === "string");
  return done(await savePreAuditReview(actor.id, jobId, num(formData), values, typeof formData.get("stamp") === "string" ? (formData.get("stamp") as string) : undefined), jobId);
}

export async function returnToPicAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return done(await returnToPic(actor.id, jobId, num(formData), str(formData, "reason")), jobId);
}

export async function sendToPartnerAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return done(await sendToPartner(actor.id, jobId, num(formData)), jobId);
}

export async function returnToManagerAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return done(await returnToManager(actor.id, jobId, num(formData), str(formData, "reason")), jobId);
}

export async function delegateAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return done(await delegatePreAuditApproval(actor.id, jobId, num(formData), str(formData, "managerId")), jobId);
}

export async function approveAction(jobId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return done(await approvePreAudit(actor.id, jobId, num(formData), { checklistConfirmed: formData.get("checklistConfirmed") === "on", note: str(formData, "note") }), jobId);
}
