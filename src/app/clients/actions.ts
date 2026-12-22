"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CLIENT_CREATE_ROLES } from "@/lib/clients/permissions";
import { setClientRemoved } from "@/lib/clients/remove";
import { teamFormValues } from "@/lib/clients/team";
import { declineJointOpening, isJointOnly, readDecision, recordJointAccepted } from "@/lib/jobs/joint-decision";
import { openJobs } from "@/lib/jobs/open";
import { sendAdminWorkBill, sendCompanyBill } from "@/lib/timesheet/billing";
import { bulkAssignClients } from "@/lib/clients/bulk";
import { addJointManager, endJointManager } from "@/lib/clients/managers";
import { recordSales, reviseFee } from "@/lib/commercial/service";
import { confirmPeriod, correctPeriod } from "@/lib/periods/service";
import { clientFormValues, externalAuditorFormValues } from "@/lib/clients/schema";
import {
  addExternalAuditor,
  changePaymentStatus,
  createClient,
  removeExternalAuditor,
  updateClient,
  updateExternalAuditor,
} from "@/lib/clients/service";
import { requireStaff } from "@/lib/current-staff";
import type { FormState } from "@/lib/form-state";

function refresh(result: FormState) {
  if (result?.ok) revalidatePath("/clients", "layout");
  return result;
}

export async function createClientAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff(CLIENT_CREATE_ROLES);
  const result = await createClient(actor, clientFormValues(formData));
  if (!result.ok || !result.clientId) return result;
  revalidatePath("/clients", "layout");
  redirect(`/clients/${result.clientId}`);
}

export async function updateClientAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return refresh(await updateClient(actor, id, clientFormValues(formData), { confirmOutstanding: formData.get("confirmOutstanding") === "on", managerChangeReason: formData.get("managerChangeReason"), moveOlderJobs: formData.get("moveOlderJobs") === "on" }));
}

export async function changePaymentStatusAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return refresh(await changePaymentStatus(actor, id, formData.get("paymentStatus")));
}

export async function addExternalAuditorAction(
  clientId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff();
  return refresh(await addExternalAuditor(actor, clientId, externalAuditorFormValues(formData)));
}

export async function updateExternalAuditorAction(
  auditorId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireStaff();
  return refresh(await updateExternalAuditor(actor, auditorId, externalAuditorFormValues(formData)));
}

export async function removeExternalAuditorAction(auditorId: string): Promise<FormState> {
  const actor = await requireStaff();
  return refresh(await removeExternalAuditor(actor, auditorId));
}

// "" leaves a field alone; "none" clears it.
function bulkValue(value: FormDataEntryValue | null): string | null | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  return value === "none" ? null : value;
}

export async function setClientRemovedAction(clientId: string, removed: boolean): Promise<FormState> {
  const actor = await requireStaff();
  const result = await setClientRemoved(actor, clientId, removed);
  if (result.ok) {
    revalidatePath("/clients");
    revalidatePath(`/clients/${clientId}`);
  }
  return result;
}

export async function sendCompanyBillAction(clientId: string, year: number | string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await sendCompanyBill(actor, clientId, year, {
    audit: formData.get("audit") ?? undefined,
    tax: formData.get("tax") ?? undefined,
    auditNoCharge: formData.get("auditNoCharge") ?? undefined,
    auditReason: formData.get("auditReason") ?? undefined,
    taxNoCharge: formData.get("taxNoCharge") ?? undefined,
    taxReason: formData.get("taxReason") ?? undefined,
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function sendAdminWorkBillAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await sendAdminWorkBill(actor, clientId, {
    amount: formData.get("amount") ?? undefined,
    noCharge: formData.get("noCharge") === "on",
    reason: formData.get("reason") ?? undefined,
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function openJobsAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  // A joint Manager answers Accept or Decline for the year. The primary Manager is not asked, and nothing else about who may open jobs changes.
  const jointOnly = await isJointOnly(actor, clientId);
  const yearEnd = typeof formData.get("yearEnd") === "string" && /^\d{4}-\d{2}-\d{2}$/.test(String(formData.get("yearEnd"))) ? String(formData.get("yearEnd")) : undefined;
  if (jointOnly) {
    const decision = readDecision(formData.get("decision"));
    if (!decision) return { ok: false, error: "As a joint Manager, choose Accept and open, or Decline." };
    if (decision === "decline") {
      const declined = await declineJointOpening(actor, clientId, { year: Number(formData.get("year")), yearEnd, reason: formData.get("reason") });
      if (declined.ok) revalidatePath("/", "layout");
      return declined;
    }
  }
  const result = await openJobs(actor, clientId, {
    year: formData.get("year"),
    audit: formData.get("audit") === "on",
    forms: formData.getAll("forms").map(String),
    title: String(formData.get("title") ?? ""),
    noticeDate: String(formData.get("noticeDate") ?? ""),
    ...(formData.has("askCounts") && { counts: formData.getAll("counts").map(String) }),
    ...teamFormValues(formData),
  });
  if (result.ok) {
    if (jointOnly) await recordJointAccepted(actor, clientId, { year: Number(formData.get("year")), yearEnd, opened: result.message ?? "Jobs opened" });
    revalidatePath("/", "layout");
  }
  return result;
}

export async function bulkAssignAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return refresh(
    await bulkAssignClients(actor, {
      clientIds: formData.getAll("clientIds").map(String),
      seniorId: bulkValue(formData.get("seniorId")),
      managerId: bulkValue(formData.get("managerId")),
      managerChangeReason: formData.get("managerChangeReason"),
      moveOlderJobs: formData.get("moveOlderJobs") === "on",
    }),
  );
}

// Appointing and ending a joint Manager. The service checks who may.
export async function addJointManagerAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return refresh(await addJointManager(actor, clientId, String(formData.get("staffId") ?? ""), formData.get("reason"), formData.get("startsOn")));
}

export async function endJointManagerAction(clientId: string, staffId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  return refresh(await endJointManager(actor, clientId, staffId, formData.get("reason"), formData.get("endsOn")));
}

// Annual sales and agreed fees. The service checks who may do what.
const sectionFields = (formData: FormData, names: string[]) => Object.fromEntries(names.map((name) => [name, formData.get(name)]));

export async function recordSalesAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await recordSales(actor, clientId, sectionFields(formData, ["periodStart", "periodEnd", "amount", "status", "source", "sourceNote", "reason", "expectedRevisionNo"]) as never);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function confirmPeriodAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await confirmPeriod(actor, String(formData.get("periodId") ?? ""));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function correctPeriodAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await correctPeriod(actor, String(formData.get("periodId") ?? ""), sectionFields(formData, ["startsOn", "endsOn", "source", "sourceNote", "reason", "expectedEndsOn", "expectedStartsOn", "shownStartsOn"]));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function reviseFeeAction(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff();
  const result = await reviseFee(actor, clientId, sectionFields(formData, ["service", "periodEnd", "amount", "notApplicable", "status", "source", "sourceNote", "effectiveFrom", "reason", "mpApprovedBy", "mpApprovedOn", "mpApprovalNote", "expectedRevisionNo"]) as never);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
