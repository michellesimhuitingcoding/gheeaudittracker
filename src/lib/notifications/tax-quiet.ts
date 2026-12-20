import { stillOurClient } from "@/lib/clients/working";
import { JOINT_NOW, managerIdsOf } from "@/lib/clients/manager-of";
import { daysSince, lastActivity } from "@/lib/checkin/activity";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { TAX_FORM_LABELS, daysUntil } from "@/lib/tax/forms";
import type { Settings } from "@/lib/settings/schema";
import { getSettings } from "@/lib/settings/service";
import { taxQuietDays } from "@/lib/tax/quiet";

const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

// A quiet tax job warns its person in charge once. If it is still quiet a week later the
// Manager is told once. Nothing is repeated for the same quiet spell: activity closes the
// warnings, and a later lapse starts a new spell.
export async function raiseTaxQuietAlerts(now = new Date(), settings?: Settings): Promise<number> {
  const rules = settings ?? (await getSettings());
  const today = todayInMyt(now);
  const jobs = await db.taxJob.findMany({
    where: { stage: { in: ["PREPARING", "MANAGER_REVIEW", "PARTNER_REVIEW", "FINALISATION"] }, dueDate: { not: null }, client: stillOurClient },
    select: {
      id: true,
      form: true,
      title: true,
      stage: true,
      dueDate: true,
      createdAt: true,
      clientId: true,
      client: {
        select: { name: true, managerId: true, jointManagers: JOINT_NOW, seniorId: true, assignedStaff: { select: { staffId: true } } },
      },
      checkIns: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      notifications: { where: { kind: { in: ["NO_UPDATE_STAFF", "NO_UPDATE_MANAGER"] } }, select: { kind: true, createdAt: true } },
    },
  });

  let raised = 0;
  for (const job of jobs) {
    const last = lastActivity([job.createdAt, job.checkIns[0]?.createdAt, job.stageChanges[0]?.at]) ?? job.createdAt;
    const days = taxQuietDays({ stage: job.stage, dueDate: iso(job.dueDate) }, todayInMyt(last), today, rules.quietDays);
    if (days === null) continue;
    const sinceActivity = job.notifications.filter((row) => row.createdAt > last);
    const name = job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form];
    const left = daysUntil(iso(job.dueDate)!, today);
    const when = left < 0 ? `overdue by ${-left} days` : left === 0 ? "due today" : `due in ${left} days`;
    const message = `${name} has had no activity for ${days} days and is ${when}.`;
    const base = { clientId: job.clientId, taxJobId: job.id, message };

    if (!sinceActivity.some((row) => row.kind === "NO_UPDATE_STAFF")) {
      const staff = job.client.seniorId ? [job.client.seniorId] : job.client.assignedStaff.map((row) => row.staffId);
      const recipients = staff.length > 0 ? staff : managerIdsOf(job.client);
      for (const recipientId of recipients) {
        await db.notification.create({ data: { ...base, recipientId, kind: "NO_UPDATE_STAFF" } });
        raised++;
      }
      continue;
    }
    const first = sinceActivity.find((row) => row.kind === "NO_UPDATE_STAFF")!;
    const sinceFirst = daysSince(first.createdAt, now);
    if (
      managerIdsOf(job.client).length > 0 &&
      rules.quietManagerExtraDays > 0 &&
      sinceFirst >= rules.quietManagerExtraDays &&
      !sinceActivity.some((row) => row.kind === "NO_UPDATE_MANAGER")
    ) {
      for (const recipientId of managerIdsOf(job.client)) await db.notification.create({ data: { ...base, recipientId, kind: "NO_UPDATE_MANAGER" } });
      raised++;
    }
  }
  return raised;
}
