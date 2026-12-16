import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { canCheckIn } from "@/lib/checkin/activity";
import { todayInMyt } from "@/lib/format";
import { closeNoUpdateAlerts } from "@/lib/notifications/service";

type Tx = Prisma.TransactionClient;

// Doing the work is the check-in: saving a quick update, logging hours to a job or moving its
// stage records the person as having worked on it today, and clears its "no update" warnings.
// Nobody has to press a check-in button. Only roles that check in are recorded.
export async function recordWork(
  tx: Tx,
  actor: { id: string; role: Role },
  target: { auditJobId: string } | { taxJobId: string },
  now = new Date(),
) {
  if (!canCheckIn(actor.role)) return;
  const date = new Date(todayInMyt(now));
  if ("auditJobId" in target) {
    await tx.jobCheckIn.createMany({ data: { jobId: target.auditJobId, staffId: actor.id, date }, skipDuplicates: true });
    await closeNoUpdateAlerts(tx, target.auditJobId);
    return;
  }
  await tx.taxJobCheckIn.createMany({ data: { taxJobId: target.taxJobId, staffId: actor.id, date }, skipDuplicates: true });
  await tx.notification.updateMany({
    where: { taxJobId: target.taxJobId, kind: { in: ["NO_UPDATE_STAFF", "NO_UPDATE_MANAGER"] }, closedAt: null },
    data: { closedAt: now },
  });
}
