import { decideExtensionAction, recordCountAction, requestExtensionAction, setJobCountsAction } from "@/app/batch-actions";
import { CountDoneForm, CountsNeededForm, ExtensionDecisionForm, ExtensionRequestForm } from "@/components/batch-forms";
import { Card } from "@/components/ui";
import type { AuditStage, Role } from "@/generated/prisma/enums";
import { COUNTS } from "@/lib/counts/kinds";
import { canSetJobCounts } from "@/lib/counts/service";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { canConfirmPreAuditDeadline } from "@/lib/jobs/deadline";
import { canRecordDocuments } from "@/lib/jobs/documents";
import { canRequestExtension, extensionOpen } from "@/lib/jobs/extension";

type Viewer = { id: string; role: Role };
type Job = {
  id: string;
  stage: AuditStage | null;
  preAuditDeadline: Date | null;
  needsStockCount: boolean;
  needsCashCount: boolean;
  needsPpeSighting: boolean;
  client: {
    managerId: string | null;
    partnerId: string | null;
    seniorId: string | null;
    assignedStaff: { staffId: string }[];
    signingPartners: { partnerId: string }[];
  };
};

export async function CountsCard({ job, viewer }: { job: Job; viewer: Viewer }) {
  const [done, hours] = await Promise.all([
    db.auditCount.findMany({ where: { jobId: job.id }, include: { doneBy: { select: { name: true } } } }),
    db.timesheetEntry.groupBy({
      by: ["category"],
      where: { jobId: job.id, category: { in: COUNTS.map((count) => count.category) } },
      _sum: { hours: true },
    }),
  ]);
  const shown = COUNTS.filter((count) => job[count.flag] || done.some((row) => row.kind === count.kind));
  const canSet = canSetJobCounts(viewer, job.client);
  if (shown.length === 0 && !canSet) return null;
  const canRecord = canRecordDocuments(viewer, job.client);

  return (
    <Card title="Counts">
      {shown.length === 0 && <p className="text-sm text-navy">No count is needed on this job.</p>}
      <ul className="flex flex-col gap-4">
        {shown.map((count) => {
          const row = done.find((item) => item.kind === count.kind);
          const logged = Number(hours.find((item) => item.category === count.category)?._sum.hours ?? 0);
          return (
            <li key={count.kind} className="flex flex-col gap-2">
              <p className="text-sm text-navy">
                <strong>{count.label}</strong>: {row ? `done on ${formatDate(row.countedOn)} by ${row.doneBy.name}` : "not done yet"}
                <span className="text-navy/60"> · {logged} h logged</span>
              </p>
              {canRecord && job[count.flag] && (
                <CountDoneForm
                  action={recordCountAction.bind(null, job.id, count.kind)}
                  current={row ? isoDate(row.countedOn) : null}
                  today={todayInMyt()}
                />
              )}
            </li>
          );
        })}
      </ul>
      {canSet && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-cobalt">Change the counts this job needs</summary>
          <div className="mt-2">
            <CountsNeededForm
              action={setJobCountsAction.bind(null, job.id)}
              options={COUNTS.map((count) => ({ kind: count.kind, label: count.label, needed: job[count.flag] }))}
            />
          </div>
        </details>
      )}
    </Card>
  );
}

export async function ExtensionRequests({ job, viewer }: { job: Job; viewer: Viewer }) {
  const requests = await db.preAuditExtension.findMany({
    where: { jobId: job.id },
    include: { requestedBy: { select: { name: true } }, decidedBy: { select: { name: true } } },
    orderBy: { requestedAt: "desc" },
  });
  const pending = requests.some((row) => row.approved === null);
  const decides = canConfirmPreAuditDeadline(viewer, {
    partnerId: job.client.partnerId,
    signingPartnerIds: job.client.signingPartners.map((row) => row.partnerId),
  });
  return (
    <>
      {requests.map((row) => (
        <div key={row.id} className="flex flex-col gap-2 rounded-md border border-line bg-alabaster p-3 text-sm text-navy">
          <p>
            {row.requestedBy.name} asked for <strong>{formatDate(row.requestedDate)}</strong>: {row.reason}
          </p>
          {row.approved === null ? (
            decides ? (
              <ExtensionDecisionForm action={decideExtensionAction.bind(null, row.id)} />
            ) : (
              <p className="text-navy/60">Waiting for the Partner.</p>
            )
          ) : (
            <p className="text-navy/60">
              {row.approved ? "Approved" : "Refused"} by {row.decidedBy?.name}
              {row.decisionNote ? `: ${row.decisionNote}` : ""}
            </p>
          )}
        </div>
      ))}
      {!pending && job.preAuditDeadline && extensionOpen(job.stage) && canRequestExtension(viewer, job.client) && (
        <ExtensionRequestForm action={requestExtensionAction.bind(null, job.id)} />
      )}
    </>
  );
}
