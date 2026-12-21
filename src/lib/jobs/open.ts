import type { Role, TaxForm } from "@/generated/prisma/enums";
import type { FormState } from "@/lib/form-state";
import { createAuditJob } from "@/lib/jobs/service";
import { createTaxJob } from "@/lib/tax/service";
import { readyPlanAdopter } from "@/lib/planning/plans";

type Team = { seniorId: string; assignedStaffIds: string[] };

// Opens the ticked jobs for one company and one year, puts the chosen staff on the company and records
// which counts the audit needs.
export async function openJobs(
  actor: { id: string; role: Role },
  clientId: string,
  // `title` names an "Other tax service"; `noticeDate` is for an appeal. `counts` are the ones the new audit job needs.
  input: { year: unknown; periodEnd?: string; audit: boolean; forms: string[]; title?: string; noticeDate?: string; counts?: string[]; team?: Team },
): Promise<NonNullable<FormState>> {
  const forms = [...new Set(input.forms)];
  if (!input.audit && forms.length === 0) return { ok: false, error: "Tick at least one job to open." };
  const team = input.team ? { team: input.team } : {};
  const results = [];
  if (input.audit) results.push(await createAuditJob(actor, clientId, { year: input.year, ...(input.periodEnd && { periodEnd: input.periodEnd }), ...team, counts: input.counts }, readyPlanAdopter(actor, clientId, "AUDIT")));
  for (const form of forms) {
    const extra = {
      ...(input.periodEnd && { periodEnd: input.periodEnd }),
      ...(form === "OTHER" && { title: input.title }),
      ...((form === "FORM_Q" || form === "FORM_N") && { noticeDate: input.noticeDate }),
    };
    results.push(await createTaxJob(actor, clientId, { form: form as TaxForm, year: input.year, ...extra, ...team }, readyPlanAdopter(actor, clientId, "TAX", form)));
  }
  const done: string[] = [];
  const failed: string[] = [];
  for (const result of results) {
    if (result.ok) done.push(result.message ?? "Job created.");
    else failed.push(result.error ?? Object.values(result.fieldErrors ?? {}).flat().join(" "));
  }
  if (done.length === 0) return { ok: false, error: [...new Set(failed)].join(" ") };
  return { ok: true, message: [...done, ...new Set(failed)].join(" ") };
}
