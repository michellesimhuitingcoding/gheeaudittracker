import { backlogJobIds } from "@/lib/jobs/backlog-ids";
import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { stillOurClient } from "@/lib/clients/working";
import { JOINT_NOW, managerIdsOf } from "@/lib/clients/manager-of";
import type { NotificationKind } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { DEADLINE_KINDS, PRE_FIELDWORK_STAGES, TAX_UNFILED_STAGES, deadlineLevel } from "@/lib/notifications/rules";
import { isOperationalRole } from "@/lib/roles";
import type { Settings } from "@/lib/settings/schema";
import { getSettings } from "@/lib/settings/service";
import { TAX_FORM_LABELS, daysUntil, mitrsDueDate } from "@/lib/tax/forms";

const iso = (date: Date) => date.toISOString().slice(0, 10);

const clientSelect = {
  name: true,
  managerId: true,
  jointManagers: JOINT_NOW,
  partnerId: true,
  seniorId: true,
  assignedStaff: { select: { staffId: true, staff: { select: { role: true } } } },
} as const;

type Pending = {
  target: { jobId: string } | { taxJobId: string };
  clientId: string;
  client: { name: string; managerId: string | null; jointManagers?: { staffId: string }[]; partnerId: string | null; seniorId: string | null; assignedStaff: { staffId: string; staff: { role: Parameters<typeof isOperationalRole>[0] } }[] };
  what: string;
  due: Date;
  sent: { kind: NotificationKind; message: string; createdAt: Date }[];
};

// The person in charge (or the assigned Juniors and Seniors) is reminded; the Manager too once it is
// a day away or overdue, or when nobody else is on the client.
function recipients(client: Pending["client"], level: NotificationKind, copyPartner: boolean): string[] {
  const staff = client.seniorId
    ? [client.seniorId]
    : client.assignedStaff.filter((row) => isOperationalRole(row.staff.role)).map((row) => row.staffId);
  const managers = managerIdsOf(client);
  const withManager = managers.length > 0 && (level !== "DEADLINE_WEEK" || staff.length === 0);
  const ids = withManager ? [...staff, ...managers] : staff;
  if (copyPartner && level === "DEADLINE_OVERDUE" && client.partnerId) ids.push(client.partnerId);
  return [...new Set(ids)];
}

// Once a day: tax due dates and pre-audit deadlines, first, urgent and overdue, as set on the Settings
// page. Each is sent once for a given date (overdue can repeat), so changing the date starts again. Reminders close when the work is done or the
// date changes.
export async function raiseDeadlineReminders(now = new Date(), settings?: Settings): Promise<number> {
  const rules = settings ?? (await getSettings());
  const today = todayInMyt(now);
  const sent = { where: { kind: { in: DEADLINE_KINDS } }, select: { kind: true, message: true, createdAt: true } } as const;
  const [taxJobs, auditJobs, mitrsJobs] = await Promise.all([
    db.taxJob.findMany({
      where: { stage: { in: TAX_UNFILED_STAGES }, dueDate: { not: null }, client: stillOurClient },
      select: { id: true, form: true, title: true, dueDate: true, clientId: true, client: { select: clientSelect }, notifications: sent },
    }),
    db.auditJob.findMany({
      where: { OR: [{ stage: null }, { stage: { in: PRE_FIELDWORK_STAGES } }], preAuditDeadline: { not: null }, client: stillOurClient },
      select: { id: true, year: true, period: { select: { endsOn: true } }, preAuditDeadline: true, clientId: true, client: { select: clientSelect }, notifications: sent },
    }),
    // Returns that are in, with the MITRS submission still to make.
    db.taxJob.findMany({
      where: { stage: "FILED", form: { in: ["FORM_C", "FORM_PT"] }, mitrsUploadedAt: null, dueDate: { not: null }, client: stillOurClient },
      select: { id: true, form: true, dueDate: true, dueDateEditedAt: true, clientId: true, client: { select: clientSelect }, notifications: sent },
    }),
  ]);
  const ambiguous = await ambiguousYears();
  const pending: Pending[] = [
    ...taxJobs.map((job) => ({
      target: { taxJobId: job.id },
      clientId: job.clientId,
      client: job.client,
      what: job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form],
      due: job.dueDate!,
      sent: job.notifications,
    })),
    ...mitrsJobs.map((job) => ({
      target: { taxJobId: job.id },
      clientId: job.clientId,
      client: job.client,
      what: `MITRS for ${TAX_FORM_LABELS[job.form]}`,
      due: new Date(`${mitrsDueDate(iso(job.dueDate!), job.dueDateEditedAt !== null)}T00:00:00Z`),
      sent: job.notifications,
    })),
    ...auditJobs.map((job) => ({
      target: { jobId: job.id },
      clientId: job.clientId,
      client: job.client,
      what: `Pre-audit ${fyLabel(job, ambiguous)}`,
      due: job.preAuditDeadline!,
      sent: job.notifications,
    })),
  ];

  // Close what no longer applies: the work is done, or the date in the message is not the current one.
  const stale = await db.notification.findMany({
    where: { kind: { in: DEADLINE_KINDS }, closedAt: null },
    select: { id: true, jobId: true, taxJobId: true, message: true },
  });
  const current = new Map(pending.map((item) => ["jobId" in item.target ? item.target.jobId : item.target.taxJobId, formatDate(item.due)]));
  const closeIds = stale
    .filter((row) => {
      const date = current.get((row.jobId ?? row.taxJobId)!);
      return !date || !row.message.includes(date);
    })
    .map((row) => row.id);
  if (closeIds.length > 0) await db.notification.updateMany({ where: { id: { in: closeIds } }, data: { closedAt: now } });

  const backlog = await backlogJobIds(auditJobs.map((job) => job.clientId), now);
  let raised = 0;
  for (const item of pending) {
    const left = daysUntil(iso(item.due), today);
    const level = deadlineLevel(left, rules);
    if (!level) continue;
    const date = formatDate(item.due);
    const before = item.sent.filter((row) => row.kind === level && row.message.includes(date));
    if (before.length > 0) {
      // Only an overdue reminder repeats, after the number of days chosen.
      if (level !== "DEADLINE_OVERDUE" || !rules.overdueEveryDays) continue;
      const last = before.reduce((latest, row) => (row.createdAt > latest ? row.createdAt : latest), before[0].createdAt);
      if (daysUntil(today, todayInMyt(last)) < rules.overdueEveryDays) continue;
    }
    const when = left < 0 ? `is overdue (was due ${date})` : left === 0 ? `is due today (${date})` : `is due in ${left} day${left === 1 ? "" : "s"} (${date})`;
    // A backlog year is followed up by the team; the Partner is not alerted about it.
    const to = recipients(item.client, level, rules.overdueCopyPartner && !("jobId" in item.target && backlog.has(item.target.jobId as string)));
    const active = await db.staff.findMany({ where: { id: { in: to }, active: true }, select: { id: true } });
    if (active.length === 0) continue;
    // A more urgent reminder replaces the earlier one.
    await db.notification.updateMany({ where: { ...item.target, kind: { in: DEADLINE_KINDS }, closedAt: null }, data: { closedAt: now } });
    await db.notification.createMany({
      data: active.map(({ id }) => ({
        ...item.target,
        recipientId: id,
        clientId: item.clientId,
        kind: level,
        message: `${item.client.name}: ${item.what} ${when}.`,
      })),
    });
    raised += active.length;
  }
  return raised;
}
