import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { stillOurClient } from "@/lib/clients/working";
import { managedBy } from "@/lib/clients/manager-of";
import { daysSince } from "@/lib/checkin/activity";
import { db } from "@/lib/db";
import type { WaitingItem } from "@/lib/home/waiting";
import { despatchPending } from "@/lib/jobs/despatch-flag";
import { TAX_FORM_LABELS } from "@/lib/tax/forms";

// Finished jobs whose despatch is not done, for the company's Manager and person in charge: one quiet line on Home.
// Nobody is notified; this is the same remark the job itself carries. Longest wait first.
export async function despatchWaitingOn(viewer: { id: string }, now = new Date()): Promise<WaitingItem[]> {
  const mine = { client: { AND: [stillOurClient, { OR: [managedBy(viewer.id), { seniorId: viewer.id }] }] } };
  const ambiguous = await ambiguousYears();
  const [audits, taxes] = await Promise.all([
    db.auditJob.findMany({
      where: { stage: "DESPATCH", despatchedAt: null, noDespatch: false, archivedAt: null, ...mine },
      select: { id: true, year: true, clientId: true, period: { select: { endsOn: true } }, stage: true, createdAt: true, despatchedAt: true, noDespatch: true, client: { select: { name: true } }, stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } } },
    }),
    db.taxJob.findMany({
      where: { stage: { in: ["DESPATCH", "DONE"] }, despatchedAt: null, noDespatch: false, ...mine },
      select: { id: true, form: true, title: true, periodEnd: true, stage: true, createdAt: true, despatchedAt: true, noDespatch: true, client: { select: { name: true } }, stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } } },
    }),
  ]);

  const items: WaitingItem[] = [];
  for (const job of audits) {
    const finishedAt = job.stageChanges[0]?.at ?? job.createdAt;
    if (!despatchPending({ kind: "audit", stage: job.stage, despatchedAt: job.despatchedAt, noDespatch: job.noDespatch, finishedAt })) continue;
    items.push({ key: `da-${job.id}`, href: `/jobs/${job.id}#despatch`, clientName: job.client.name, what: `Audit ${fyLabel(job, ambiguous)}`, stage: "Despatch not done", days: daysSince(finishedAt, now), queue: "other", periodEnd: null, due: null });
  }
  for (const job of taxes) {
    const finishedAt = job.stageChanges[0]?.at ?? job.createdAt;
    if (!despatchPending({ kind: "tax", stage: job.stage, despatchedAt: job.despatchedAt, noDespatch: job.noDespatch, finishedAt })) continue;
    const what = job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : `${TAX_FORM_LABELS[job.form]} ${job.periodEnd.getUTCFullYear()}`;
    items.push({ key: `dt-${job.id}`, href: `/tax-jobs/${job.id}#${job.stage === "DESPATCH" ? "action" : "despatch"}`, clientName: job.client.name, what, stage: "Despatch not done", days: daysSince(finishedAt, now), queue: "other", periodEnd: null, due: null });
  }
  return items.sort((a, b) => b.days - a.days);
}
