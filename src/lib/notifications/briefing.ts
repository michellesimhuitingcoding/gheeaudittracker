import { stillOurClient } from "@/lib/clients/working";
import type { Role } from "@/generated/prisma/enums";
import { STUCK_AFTER_DAYS } from "@/lib/jobs/board";
import { openAuditJobWhere } from "@/lib/jobs/stages";
import { daysSince } from "@/lib/checkin/activity";
import { clientListFilter } from "@/lib/clients/permissions";
import { db } from "@/lib/db";
import { todayDate } from "@/lib/deadlines";
import { activeNotices } from "@/lib/notices/service";
import { openCounts } from "@/lib/notifications/service";
import { openRevisionReminders } from "@/lib/tax/service";

export type Briefing = {
  action: number;
  fyi: number;
  // On the viewer's own clients; null for roles with no own list.
  jobs: { open: number; stuck: number } | null;
  // CP204 revise-or-not reminders still waiting for the client's answer. jobId is set when there is one.
  revisions: { count: number; jobId: string | null };
  // Notices from the Master Admin that the viewer has not marked as read.
  notices?: string[];
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The sentences of the Morning Briefing.
export function briefingLines(briefing: Briefing): string[] {
  const lines = [
    ...(briefing.notices ?? []).map((text) => `Notice: ${text}`),
    briefing.action === 0
      ? "Nothing needs your action."
      : `${plural(briefing.action, "item")} ${briefing.action === 1 ? "needs" : "need"} your action.`,
  ];
  if (briefing.fyi > 0) lines.push(`${plural(briefing.fyi, "update")} to read.`);
  if (briefing.jobs) {
    lines.push(
      briefing.jobs.stuck > 0
        ? `${plural(briefing.jobs.open, "open job")} on your clients, ${briefing.jobs.stuck} stuck over ${STUCK_AFTER_DAYS} days.`
        : `${plural(briefing.jobs.open, "open job")} on your clients, none stuck.`,
    );
  }
  if (briefing.revisions.count > 0) {
    lines.push(
      `${plural(briefing.revisions.count, "CP204 revise reminder")} ${briefing.revisions.count === 1 ? "needs" : "need"} the client's answer.`,
    );
  }
  return lines;
}

// The briefing for today, or null if the viewer has already dismissed it.
export async function briefingFor(viewer: { id: string; role: Role }, now = new Date()): Promise<Briefing | null> {
  const today = todayDate(now);
  const staff = await db.staff.findUnique({ where: { id: viewer.id }, select: { briefingSeenOn: true } });
  if (staff?.briefingSeenOn && staff.briefingSeenOn.getTime() >= today.getTime()) return null;

  const counts = await openCounts(viewer.id);
  const filter = clientListFilter(viewer, {});
  let jobs: Briefing["jobs"] = null;
  if (filter && Object.keys(filter).length > 0) {
    const rows = await db.auditJob.findMany({
      where: { client: { AND: [filter, stillOurClient] }, ...openAuditJobWhere },
      select: { createdAt: true, stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } } },
    });
    const days = rows.map((row) => daysSince(row.stageChanges[0]?.at ?? row.createdAt, now));
    jobs = { open: rows.length, stuck: days.filter((value) => value > STUCK_AFTER_DAYS).length };
  }
  const reminders = await openRevisionReminders(viewer, today.toISOString().slice(0, 10));
  const revisions = { count: reminders.length, jobId: reminders.length === 1 ? reminders[0].taxJobId : null };
  const notices = (await activeNotices(viewer, now)).filter((notice) => !notice.read).map((notice) => notice.text);
  return { action: counts.ACTION_REQUIRED, fyi: counts.FYI, jobs, revisions, notices };
}

export async function dismissBriefing(viewerId: string, now = new Date()) {
  await db.staff.update({ where: { id: viewerId }, data: { briefingSeenOn: todayDate(now) } });
}
