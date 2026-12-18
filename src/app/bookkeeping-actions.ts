"use server";

import { revalidatePath } from "next/cache";
import { addBookkeepingBill, removeBookkeepingBill, saveBookkeeper, updateBookkeepingBill } from "@/lib/bookkeeping/service";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";

const field = (formData: FormData, name: string) => formData.get(name) ?? undefined;
const billInput = (formData: FormData) => ({ category: field(formData, "category"), billedOn: field(formData, "billedOn"), amount: field(formData, "amount"), invoiceNo: field(formData, "invoiceNo"), note: field(formData, "note") });

export async function saveBookkeeperAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await saveBookkeeper(await requireStaff(), clientId, { name: field(formData, "name"), phone: field(formData, "phone") });
  if (result.ok) revalidatePath(`/clients/${clientId}`);
  return result;
}

export async function addBookkeepingBillAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await addBookkeepingBill(await requireStaff(), clientId, billInput(formData));
  if (result.ok) revalidatePath(`/clients/${clientId}`);
  return result;
}

export async function updateBookkeepingBillAction(clientId: string, billId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await updateBookkeepingBill(await requireStaff(), billId, billInput(formData));
  if (result.ok) revalidatePath(`/clients/${clientId}`);
  return result;
}

export async function removeBookkeepingBillAction(clientId: string, billId: string): Promise<FormState> {
  const result = await removeBookkeepingBill(await requireStaff(), billId);
  if (result.ok) revalidatePath(`/clients/${clientId}`);
  return result;
}
