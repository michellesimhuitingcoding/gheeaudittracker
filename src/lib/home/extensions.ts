import { stillOurClient } from "@/lib/clients/working";
import { db } from "@/lib/db";
import { extensionOpen } from "@/lib/jobs/extension";
import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import type { Role } from "@/generated/prisma/enums";

export type ExtensionItem = {
  jobId: string;
  clientName: string;
  fy: string;
  deadline: Date | null;
  requestedDate: Date;
  reason: string;
  requestedBy: string;
  // How many times more time has been asked for on this job, this request included.
  times: number;
  // Also waiting for the Partner to approve the Pre-Audit itself: a second, separate decision.
  alsoApproval: boolean;
};

// Requests for more Pre-Audit time that this Partner can decide: the client's Partner or a signing partner.
export async function extensionRequestsFor(viewer: { id: string; role: Role }): Promise<ExtensionItem[]> {
  if (viewer.role !== "PARTNER") return [];
  const rows = await db.preAuditExtension.findMany({
    where: { approved: null, job: { client: { AND: [stillOurClient, { OR: [{ partnerId: viewer.id }, { signingPartners: { some: { partnerId: viewer.id } } }] }] } } },
    orderBy: [{ requestedAt: "asc" }],
    select: {
      requestedDate: true,
      reason: true,
      requestedBy: { select: { name: true } },
      job: {
        select: {
          id: true,
          year: true,
          clientId: true,
          stage: true,
          preAuditDeadline: true,
          period: { select: { endsOn: true } },
          preAudit: { select: { state: true } },
          client: { select: { name: true } },
          _count: { select: { preAuditExtensions: true } },
        },
      },
    },
  });
  const ambiguous = await ambiguousYears();
  return rows
    .filter((row) => extensionOpen(row.job.stage))
    .map((row) => ({
      jobId: row.job.id,
      clientName: row.job.client.name,
      fy: fyLabel(row.job, ambiguous),
      deadline: row.job.preAuditDeadline,
      requestedDate: row.requestedDate,
      reason: row.reason,
      requestedBy: row.requestedBy.name,
      times: row.job._count.preAuditExtensions,
      alsoApproval: row.job.preAudit?.state === "SENT_TO_PARTNER",
    }));
}
