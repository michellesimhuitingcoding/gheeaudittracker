import type { EntityType } from "@/generated/prisma/enums";
import { periodEnds } from "@/lib/calendar-deadlines";
import { db } from "@/lib/db";
import { isAuditable } from "@/lib/jobs/service";
import { openAuditJobWhere } from "@/lib/jobs/stages";
import { engagementOf } from "@/lib/monitor/engagement";
import { TAX_FORM_LABELS, mainFormFor, openTaxJobWhere } from "@/lib/tax/forms";
import { SUBMITTED_STAGES } from "@/lib/tax/permissions";

type EngagementClient = { id: string; entityType: EntityType; services: string[]; fyeDay: number; fyeMonth: number };
const iso = (date: Date | null | undefined) => (date ? date.toISOString().slice(0, 10) : null);

// The overall status of each company, from every job it has (open or finished). Read in four queries however many companies.
export async function engagementsFor(clients: readonly EngagementClient[], today: string) {
  const clientIds = clients.map((client) => client.id);
  const [everyAudit, everyTax, everyPeriod, openAudit, openTax] = await Promise.all([
    db.auditJob.findMany({ where: { clientId: { in: clientIds } }, select: { id: true, clientId: true, year: true, mbrsSubmittedAt: true, period: { select: { endsOn: true } } } }),
    db.taxJob.findMany({ where: { clientId: { in: clientIds } }, select: { id: true, clientId: true, form: true, periodEnd: true, mitrsUploadedAt: true, stage: true, submittedOn: true } }),
    db.financialPeriod.findMany({ where: { clientId: { in: clientIds } }, select: { clientId: true, endsOn: true } }),
    db.auditJob.findMany({ where: { AND: [{ clientId: { in: clientIds } }, openAuditJobWhere] }, select: { id: true } }),
    db.taxJob.findMany({ where: { AND: [{ clientId: { in: clientIds } }, openTaxJobWhere] }, select: { id: true } }),
  ]);
  const openAuditIds = new Set(openAudit.map((job) => job.id));
  const openTaxIds = new Set(openTax.map((job) => job.id));
  const year = Number(today.slice(0, 4));
  return new Map(
    clients.map((client) => {
      // The latest financial period that has already ended (from the recorded periods and the year end), which every obligation is judged against.
      const recorded = everyPeriod.filter((row) => row.clientId === client.id).map((row) => iso(row.endsOn)!);
      const expectedEnd = periodEnds({ fyeDay: client.fyeDay, fyeMonth: client.fyeMonth, periods: recorded }, year - 2, year).filter((end) => end < today).pop() ?? null;
      const main = mainFormFor(client.entityType);
      return [
        client.id,
        engagementOf({
          expectedEnd,
          services: client.services,
          entityType: client.entityType,
          auditable: isAuditable(client),
          auditJobs: everyAudit.filter((job) => job.clientId === client.id).map((job) => ({ open: openAuditIds.has(job.id), mbrsDone: job.mbrsSubmittedAt !== null, periodEnd: iso(job.period?.endsOn), year: job.year })),
          taxJobs: everyTax
            .filter((job) => job.clientId === client.id)
            .map((job) => ({ form: job.form, open: openTaxIds.has(job.id), mitrsDone: job.mitrsUploadedAt !== null, filed: job.submittedOn !== null || SUBMITTED_STAGES.includes(job.stage), periodEnd: iso(job.periodEnd) ?? undefined })),
          mainForm: main,
          mainFormLabel: TAX_FORM_LABELS[main],
          // Form BE is for the calendar year; the other main returns follow the company's financial periods.
          mainReturnEnd: main === "FORM_BE" ? `${year - 1}-12-31` : expectedEnd,
        }),
      ] as const;
    }),
  );
}
