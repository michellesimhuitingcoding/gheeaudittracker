import type { Role, TaxForm } from "@/generated/prisma/enums";
import { setClientCounts } from "@/lib/counts/service";
import type { FormState } from "@/lib/form-state";
import { createAuditJob } from "@/lib/jobs/service";
import { createTaxJob } from "@/lib/tax/service";

type Team = { seniorId: string; assignedStaffIds: string[] };

// Opens the ticked jobs for one company and one year, puts the chosen staff on the company and records
// which counts it needs.
export async function openJobs(
  actor: { id: string; role: Role },
  clientId: string,
  // `title` names an "Other tax service"; `noticeDate` is for an appeal. `counts` is left out when not asked.
  input: { year: unknown; audit: boolean; forms: string[]; title?: string; noticeDate?: string; counts?: string[]; team?: Team },
): Promise<NonNullable<FormState>> {
  const counted = input.counts ? await setClientCounts(actor, clientId, input.counts) : null;
  if (counted && !counted.ok) return { ok: false, error: counted.error };
  const forms = [...new Set(input.forms)];
  if (!input.audit && forms.length === 0) {
    if (counted?.ok && counted.message === "Saved.") return { ok: true, message: "Counts saved." };
    return { ok: false, error: "Tick at least one job to open." };
  }
  const team = input.team ? { team: input.team } : {};
  const results = [];
  if (input.audit) results.push(await createAuditJob(actor, clientId, { year: input.year, ...team }));
  for (const form of forms) {
    const extra = {
      ...(form === "OTHER" && { title: input.title }),
      ...((form === "FORM_Q" || form === "FORM_N") && { noticeDate: input.noticeDate }),
    };
    results.push(await createTaxJob(actor, clientId, { form: form as TaxForm, year: input.year, ...extra, ...team }));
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
