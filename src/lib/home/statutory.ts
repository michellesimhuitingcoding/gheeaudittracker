import type { Role } from "@/generated/prisma/enums";
import { clientListFilter } from "@/lib/clients/permissions";
import { stillOurClient } from "@/lib/clients/working";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { cp204Follower } from "@/lib/home/cp204";
import { backlogJobIds } from "@/lib/jobs/backlog-ids";
import { canOpenJobs, toOpenFor } from "@/lib/jobs/to-open-service";
import { TAX_UNFILED_STAGES } from "@/lib/notifications/rules";
import { isLeadershipRole, isOperationalRole, isSecretarialRole } from "@/lib/roles";
import { getSettings } from "@/lib/settings/service";
import { historicallyLodged, lodgementDates, lodgementStatus } from "@/lib/status/lodgement";
import { TAX_FORM_LABELS, mitrsDueDate } from "@/lib/tax/forms";

export type StatutoryItem = { key: string; client: string; what: string; due: string; href: string; backlog?: boolean; cp204?: boolean; verify?: boolean; record?: string };

const iso = (date: Date) => date.toISOString().slice(0, 10);
const dmy = (date: string) => date.split("-").reverse().join("/");

// Everything past its statutory date that this person answers for. Never folded away and never removed for being old.
export async function statutoryOverdue(viewer: { id: string; role: Role }, now = new Date()): Promise<StatutoryItem[]> {
  const filter = clientListFilter(viewer);
  // Audit Administrative follow CP204 (their own list); Admin roles have no statutory filing of their own.
  if (!filter || cp204Follower(viewer.role) || !(isLeadershipRole(viewer.role) || isOperationalRole(viewer.role) || isSecretarialRole(viewer.role))) return [];
  const today = todayInMyt(now);
  const client = { AND: [filter, stillOurClient] };
  const secretarial = isSecretarialRole(viewer.role);
  const [taxJobs, audits, lodgement, unopened] = await Promise.all([
    secretarial
      ? []
      : db.taxJob.findMany({
          where: { client, OR: [{ stage: { in: TAX_UNFILED_STAGES } }, { stage: "FILED", form: { in: ["FORM_C", "FORM_PT"] }, mitrsUploadedAt: null }] },
          select: { id: true, form: true, title: true, stage: true, periodEnd: true, dueDate: true, calculatedDueDate: true, dueDateEditedAt: true, client: { select: { name: true } } },
        }),
    db.auditJob.findMany({
      // Completed audits are included: finishing the audit does not lodge the accounts.
      where: { mbrsSubmittedAt: null, client: { AND: [filter, stillOurClient, { status: "ACTIVE", entityType: "SDN_BHD" }] } },
      select: { id: true, clientId: true, stage: true, period: { select: { endsOn: true } }, client: { select: { name: true, services: true } } },
    }),
    getSettings().then(lodgementDates),
    canOpenJobs(viewer.role) ? toOpenFor(viewer).then((result) => result.rows.filter((row) => row.status === "overdue")) : [],
  ]);
  const [backlog, recorded] = await Promise.all([backlogJobIds(audits.map((job) => job.clientId), now), historicallyLodged()]);

  const items: StatutoryItem[] = [];
  for (const job of taxJobs) {
    const due = job.dueDate ?? job.calculatedDueDate;
    if (!due) continue;
    const name = job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form];
    const filed = job.stage === "FILED";
    const date = filed ? mitrsDueDate(iso(due), job.dueDateEditedAt !== null) : iso(due);
    if (date >= today) continue;
    items.push({ key: `st-${job.id}`, client: job.client.name, what: `${filed ? `MITRS for ${name}` : name} · year end ${dmy(iso(job.periodEnd))}`, due: date, href: `/tax-jobs/${job.id}`, cp204: job.form.startsWith("CP204") });
  }
  for (const job of audits) {
    if (!job.period) continue;
    const end = iso(job.period.endsOn);
    const due = lodgement(job.clientId, end);
    const status = lodgementStatus({ due, stage: job.stage, backlog: backlog.has(job.id), recorded: recorded.has(`${job.clientId}|${end}`) }, today);
    if (!status) continue;
    const elsewhere = job.client.services.includes("SECRETARIAL") ? "" : " · secretarial work is with another firm";
    items.push({ key: `sa-${job.id}`, client: job.client.name, what: `Audited accounts to SSM · year end ${dmy(end)}${elsewhere}`, due: due!, href: `/jobs/${job.id}`, backlog: backlog.has(job.id), verify: status === "verify", record: `/clients/${job.clientId}#lodgement` });
  }
  for (const row of unopened) {
    if (!row.due || (row.form === null && recorded.has(`${row.clientId}|${row.yearEnd}`))) continue;
    items.push({ key: `su-${row.clientId}-${row.label}`, client: row.client, what: `${row.label} · job not opened`, due: row.due, href: "/open-jobs" });
  }
  return items.sort((a, b) => a.due.localeCompare(b.due) || a.client.localeCompare(b.client));
}
