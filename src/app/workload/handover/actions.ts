"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { reassignSelected } from "@/lib/staff/handover";

// Ticks arrive as "standing" (client id), "periods" (client|period) and "plans" (client|plan).
export async function reassignLeaverAction(leaverId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const by = new Map<string, { clientId: string; standing: boolean; periodIds: string[]; planIds: string[] }>();
  const sel = (id: string) => { if (!by.has(id)) by.set(id, { clientId: id, standing: false, periodIds: [], planIds: [] }); return by.get(id)!; };
  for (const v of formData.getAll("standing").map(String)) sel(v).standing = true;
  for (const v of formData.getAll("periods").map(String)) { const [c, p] = v.split("|"); if (c && p) sel(c).periodIds.push(p); }
  for (const v of formData.getAll("plans").map(String)) { const [c, p] = v.split("|"); if (c && p) sel(c).planIds.push(p); }
  const result = await reassignSelected(actor, { leaverId, replacementId: formData.get("replacementId"), selections: [...by.values()] });
  if (result.ok) {
    revalidatePath("/workload/handover");
    revalidatePath("/workload");
    revalidatePath("/open-jobs");
  }
  return result;
}
