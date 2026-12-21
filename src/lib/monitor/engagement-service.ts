import type { EntityType } from "@/generated/prisma/enums";
import { periodEnds } from "@/lib/calendar-deadlines";
import { db } from "@/lib/db";
import { isAuditable } from "@/lib/jobs/service";
import { openAuditJobWhere } from "@/lib/jobs/stages";
import { engagementOf } from "@/lib/monitor/engagement";
import { TAX_FORM_LABELS, mainFormFor, openTaxJobWhere } from "@/lib/tax/forms";
import { SUBMITTED_STAGES } from "@/lib/tax/permissions";
import { getSettings } from "@/lib/settings/service";
import { ssmDue } from "@/lib/ssm/dates";
import type { PeriodUrgency } from "@/lib/monitor/monitor";

type EngagementClient = { id: string; entityType: EntityType; services: string[]; fyeDay: number; fyeMonth: number };
// Calendar-year returns are judged by their due date, not as backlog.
const CALENDAR_FORMS: readonly string[] = ["FORM_BE", "FORM_M", "FORM_E", "FORM_EA", "CP58", "CP204B"];
const dmy = (value: string) => value.split("-").reverse().join("/");
const iso = (date: Date | null | undefined) => (date ? date.toISOString().slice(0, 10) : null);

// The overall status of each company, from every job it has (open or finished). Read in four queries however many companies.
export async function engagementsFor(clients: readonly EngagementClient[], today: string) {
  const clientIds = clients.map((client) => client.id);
  const [everyAudit, everyTax, everyPeriod, openAudit, openTax] = await Promise.all([
    db.auditJob.findMany({ where: { clientId: { in: clientIds } }, select: { id: true, clientId: true, year: true, stage: true, archivedAt: true, mbrsSubmittedAt: true, period: { select: { endsOn: true } } } }),
    db.taxJob.findMany({ where: { clientId: { in: clientIds } }, select: { id: true, clientId: true, form: true, periodEnd: true, mitrsUploadedAt: true, stage: true, submittedOn: true } }),
    db.financialPeriod.findMany({ where: { clientId: { in: clientIds } }, select: { clientId: true, endsOn: true } }),
    db.auditJob.findMany({ where: { AND: [{ clientId: { in: clientIds } }, openAuditJobWhere] }, select: { id: true } }),
    db.taxJob.findMany({ where: { AND: [{ clientId: { in: clientIds } }, openTaxJobWhere] }, select: { id: true } }),
  ]);
  const [settings, extensions] = await Promise.all([getSettings(), db.ssmExtension.findMany({ where: { clientId: { in: clientIds }, kind: "FINANCIAL_STATEMENTS" }, select: { clientId: true, forDate: true, newDue: true } })]);
  const extended = new Map(extensions.map((row) => [`${row.clientId}|${iso(row.forDate)}`, iso(row.newDue)!]));
  const openAuditIds = new Set(openAudit.map((job) => job.id));
  const openTaxIds = new Set(openTax.map((job) => job.id));
  const year = Number(today.slice(0, 4));
  return new Map(
    clients.map((client) => {
      // The latest financial period that has already ended (from the recorded periods and the year end), which every obligation is judged against.
      const recorded = everyPeriod.filter((row) => row.clientId === client.id).map((row) => iso(row.endsOn)!);
      const expectedEnd = periodEnds({ fyeDay: client.fyeDay, fyeMonth: client.fyeMonth, periods: recorded }, year - 2, year).filter((end) => end < today).pop() ?? null;
      const main = mainFormFor(client.entityType);
      const audits = everyAudit.filter((job) => job.clientId === client.id);
      const taxes = everyTax.filter((job) => job.clientId === client.id);
      const filedOf = (job: (typeof taxes)[number]) => job.submittedOn !== null || SUBMITTED_STAGES.includes(job.stage);
      // Every open period older than the latest ended one, audit and tax, with whether its own due date has passed.
      const backlog: PeriodUrgency[] = [
        ...audits
          .filter((job) => openAuditIds.has(job.id) && job.period && expectedEnd && iso(job.period.endsOn)! < expectedEnd)
          .map((job) => {
            const end = iso(job.period!.endsOn)!;
            const due = extended.get(`${client.id}|${end}`) ?? ssmDue("FINANCIAL_STATEMENTS", end, settings);
            return { label: `Audit FYE ${dmy(end)}`, overdue: due < today };
          }),
        ...taxes
          .filter((job) => openTaxIds.has(job.id) && !filedOf(job) && expectedEnd && iso(job.periodEnd)! < expectedEnd && !CALENDAR_FORMS.includes(job.form))
          .map((job) => ({ label: `${TAX_FORM_LABELS[job.form]} ${dmy(iso(job.periodEnd)!)}`, overdue: false })),
      ];
      // Steps still owed after the filing itself is done: shown on their own, never folded into "Audit complete" or "Filed".
      const afterFiling = [
        ...(client.services.includes("SECRETARIAL")
          ? audits.filter((job) => job.stage === "DESPATCH" && !job.archivedAt && !job.mbrsSubmittedAt).map((job) => `MBRS outstanding after audit completion (${job.period ? `FYE ${dmy(iso(job.period.endsOn)!)}` : job.year})`)
          : []),
        ...taxes.filter((job) => (job.form === "FORM_C" || job.form === "FORM_PT") && filedOf(job) && !job.mitrsUploadedAt).map((job) => `MITRS outstanding after ${TAX_FORM_LABELS[job.form]} filing (${dmy(iso(job.periodEnd)!)})`),
      ];
      return [
        client.id,
        { backlog, afterFiling, ...engagementOf({
          expectedEnd,
          services: client.services,
          entityType: client.entityType,
          auditable: isAuditable(client),
          auditJobs: audits.map((job) => ({ open: openAuditIds.has(job.id), mbrsDone: job.mbrsSubmittedAt !== null, periodEnd: iso(job.period?.endsOn), year: job.year })),
          taxJobs: taxes.map((job) => ({ form: job.form, open: openTaxIds.has(job.id), mitrsDone: job.mitrsUploadedAt !== null, filed: job.submittedOn !== null || SUBMITTED_STAGES.includes(job.stage), periodEnd: iso(job.periodEnd) ?? undefined })),
          mainForm: main,
          mainFormLabel: TAX_FORM_LABELS[main],
          // Form BE is for the calendar year; the other main returns follow the company's financial periods.
          mainReturnEnd: main === "FORM_BE" ? `${year - 1}-12-31` : expectedEnd,
        }) },
      ] as const;
    }),
  );
}
