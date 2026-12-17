import type { Role, TaxForm } from "@/generated/prisma/enums";
import type { FormState } from "@/lib/form-state";
import { createAuditJob } from "@/lib/jobs/service";
import { createTaxJob } from "@/lib/tax/service";

type Team = { seniorId: string; assignedStaffIds: string[] };

// Opens the ticked jobs for one company and one year, and puts the chosen staff on the company.
export async function openJobs(
  actor: { id: string; role: Role },
  clientId: string,
  // `title` and `noticeDate` belong to `other`, a form chosen from the full list.
  input: { year: unknown; audit: boolean; forms: string[]; other?: string; title?: string; noticeDate?: string; team?: Team },
): Promise<NonNullable<FormState>> {
  const forms = [...new Set([...input.forms, ...(input.other ? [input.other] : [])])];
  if (!input.audit && forms.length === 0) return { ok: false, error: "Tick at least one job to open." };
  const team = input.team ? { team: input.team } : {};
  const results = [];
  if (input.audit) results.push(await createAuditJob(actor, clientId, { year: input.year, ...team }));
  for (const form of forms) {
    const extra = form === input.other ? { title: input.title, noticeDate: input.noticeDate } : {};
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
