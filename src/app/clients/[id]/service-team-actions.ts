"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";
import { returnToSharedTeam, setServiceTeam, type SeparableService } from "@/lib/teams/service-team";

const svc = (v: FormDataEntryValue | null) => (v === "TAX" ? "TAX" : "AUDIT") as SeparableService;
const str = (formData: FormData, k: string) => String(formData.get(k) ?? "");

// The service checks who may (Partner or Master Admin only) and every rule.
export async function setServiceTeamAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setServiceTeam(actor, {
    clientId, service: svc(formData.get("service")), effectiveFrom: str(formData, "effectiveFrom"), reason: str(formData, "reason"),
    partnerId: str(formData, "partnerId"), managerId: str(formData, "managerId"), jointManagerIds: [str(formData, "joint1"), str(formData, "joint2")].filter(Boolean),
    seniorId: str(formData, "seniorId"), assignedStaffIds: formData.getAll("assisting").map(String), includesOpenJobs: formData.get("includesOpenJobs") === "on",
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function returnToSharedAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await returnToSharedTeam(actor, clientId, svc(formData.get("service")), str(formData, "effectiveFrom"), str(formData, "reason"));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
