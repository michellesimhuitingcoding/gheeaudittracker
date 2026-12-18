"use server";

import { revalidatePath } from "next/cache";
import { SET_AWAY } from "@/lib/away/schema";
import { clearStaffAway, setStaffAway } from "@/lib/away/service";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { RECORD_LAST_DAY } from "@/lib/resignation/schema";
import { setStaffLastDay } from "@/lib/resignation/service";
import { unlockStaff } from "@/lib/login-lock";
import { createStaff, resetStaffPassword, setStaffActive, updateStaff } from "@/lib/staff-service";

const MANAGE_STAFF = ["MASTER_ADMIN"] as const;

function details(formData: FormData) {
  return {
    staffId: formData.get("staffId"),
    name: formData.get("name"),
    email: formData.get("email"),
    role: formData.get("role"),
    officeExtension: formData.get("officeExtension") ?? undefined,
  };
}

export async function createStaffAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff(MANAGE_STAFF);
  const result = await createStaff(actor.id, { ...details(formData), password: formData.get("password") });
  if (result?.ok) revalidatePath("/staff", "layout");
  return result;
}

export async function updateStaffAction(
  id: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff(MANAGE_STAFF);
  const result = await updateStaff(actor.id, id, details(formData));
  if (result?.ok) revalidatePath("/staff", "layout");
  return result;
}

export async function setStaffActiveAction(
  id: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff(MANAGE_STAFF);
  const result = await setStaffActive(actor.id, id, formData.get("active") === "true");
  if (result?.ok) revalidatePath("/staff", "layout");
  return result;
}

export async function resetPasswordAction(
  id: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff(MANAGE_STAFF);
  const result = await resetStaffPassword(actor.id, id, formData.get("password"));
  // Clears the request from everyone's notification bell too.
  if (result?.ok) revalidatePath("/", "layout");
  return result;
}

export async function unlockStaffAction(id: string): Promise<FormState> {
  const actor = await requireStaff(MANAGE_STAFF);
  const result = await unlockStaff(actor.id, id);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function setAwayAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff(SET_AWAY);
  const result = await setStaffAway(actor.id, id, {
    from: formData.get("from"),
    to: formData.get("to"),
    reason: formData.get("reason"),
  });
  // The header badge shows on every page.
  if (result?.ok) revalidatePath("/", "layout");
  return result;
}

export async function clearAwayAction(id: string): Promise<FormState> {
  const actor = await requireStaff(SET_AWAY);
  const result = await clearStaffAway(actor.id, id);
  if (result?.ok) revalidatePath("/", "layout");
  return result;
}

export async function setLastDayAction(
  id: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff(RECORD_LAST_DAY);
  const result = await setStaffLastDay(actor.id, id, formData.get("lastDay"));
  if (result?.ok) revalidatePath("/staff", "layout");
  return result;
}
