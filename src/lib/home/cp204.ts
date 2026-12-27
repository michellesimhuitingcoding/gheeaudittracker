import type { Role } from "@/generated/prisma/enums";
import { clientListFilter } from "@/lib/clients/permissions";
import { stillOurClient } from "@/lib/clients/working";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { AUDIT_ADMINISTRATIVE_ROLES, isManagerRole } from "@/lib/roles";
import { cp204Rows } from "@/lib/tax/cp204";
import { TAX_FORM_LABELS, isTaxJobFinished } from "@/lib/tax/forms";

// How long before a CP204 is due that it appears on the follow-up list.
const DAYS_AHEAD = 30;
const day = (date: string) => date.split("-").reverse().join("/");

export type Cp204Item = { key: string; client: string; detail: string; href: string; overdue: boolean; on: string };

// Audit Administrative follow up CP204 line by line; Managers and Partners oversee it.
export const cp204Follower = (role: Role) => role === "AUDIT_ADMIN_ASSISTANT" || AUDIT_ADMINISTRATIVE_ROLES.includes(role);

// The same companies and reminders as the CP204 follow-up page. Read only: no date or rule is worked out here.
export async function cp204ForHome(viewer: { id: string; role: Role }, now = new Date()): Promise<Cp204Item[]> {
  if (!cp204Follower(viewer.role) && viewer.role !== "PARTNER" && !isManagerRole(viewer.role)) return [];
  const filter = clientListFilter(viewer);
  if (!filter) return [];
  const today = todayInMyt(now);
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + DAYS_AHEAD * 86_400_000).toISOString().slice(0, 10);
  const jobs = await db.taxJob.findMany({
    where: { form: { in: ["CP204", "CP204A", "CP204B"] }, client: { AND: [filter, stillOurClient] } },
    select: { id: true, form: true, stage: true, despatchedAt: true, noDespatch: true, periodEnd: true, dueDate: true, client: { select: { id: true, name: true } }, revisionReminders: { select: { month: true, status: true, opensOn: true, dueOn: true, submittedOn: true } } },
  });
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  const submissions = jobs.flatMap((job) => {
    const due = job.dueDate ? iso(job.dueDate) : null;
    if (!due || due > until || isTaxJobFinished(job)) return [];
    return [{ key: `s-${job.id}`, client: job.client.name, detail: `${TAX_FORM_LABELS[job.form]} (${job.form}) submission · year end ${day(iso(job.periodEnd))} · ${due < today ? "was due" : "due"} ${day(due)}`, href: `/tax-jobs/${job.id}`, overdue: due < today, on: due }];
  });
  const running = jobs.filter((job) => job.form === "CP204" && iso(job.periodEnd) >= today);
  const revisions = cp204Rows(
    running.map((job) => ({
      id: job.id,
      client: job.client,
      periodEnd: iso(job.periodEnd),
      stage: "",
      reminders: job.revisionReminders.map((row) => ({ month: row.month, status: row.status, opensOn: iso(row.opensOn), dueOn: iso(row.dueOn), submittedOn: row.submittedOn ? iso(row.submittedOn) : null })),
    })),
    today,
  ).flatMap((row) => {
    if (!row.next || (row.next.state !== "open" && row.next.state !== "overdue")) return [];
    return [{ key: `r-${row.id}`, client: row.client, detail: `Ask about revising (month ${row.next.month}) · year end ${day(row.periodEnd)} · by ${day(row.next.dueOn)}`, href: `/tax-jobs/${row.id}`, overdue: row.next.state === "overdue", on: row.next.dueOn }];
  });
  return [...submissions, ...revisions].sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.on.localeCompare(b.on) || a.client.localeCompare(b.client));
}
