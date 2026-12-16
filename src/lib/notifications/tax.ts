import type { Prisma } from "@/generated/prisma/client";
import type { NotificationKind, TaxStage } from "@/generated/prisma/enums";
import { TURN_KINDS } from "@/lib/notifications/rules";

type Tx = Prisma.TransactionClient;

// A tax job as the people notified see it: its client and a readable name.
export type TaxJobRef = { id: string; clientId: string; name: string };

export type TaxPeople = {
  managerId: string | null;
  partnerId: string | null;
  seniorId: string | null;
  signingPartnerIds: string[];
  assignedStaffIds: string[];
};

const others = (ids: (string | null)[], actorId: string): string[] => [
  ...new Set(ids.filter((id): id is string => Boolean(id) && id !== actorId)),
];

function notifyTax(tx: Tx, job: TaxJobRef, kind: NotificationKind, recipientIds: string[], message: string) {
  if (recipientIds.length === 0) return;
  return tx.notification.createMany({
    data: recipientIds.map((recipientId) => ({ recipientId, clientId: job.clientId, taxJobId: job.id, kind, message })),
  });
}

// The turn is done once the job moves on, so its open action items close.
function closeTaxTurns(tx: Tx, taxJobId: string) {
  return tx.notification.updateMany({
    where: { taxJobId, kind: { in: TURN_KINDS }, closedAt: null },
    data: { closedAt: new Date() },
  });
}

// A new tax job: the client's PIC and assigned staff hear that it is theirs.
export async function notifyTaxJobCreated(tx: Tx, actorId: string, job: TaxJobRef, people: TaxPeople) {
  const ids = others([people.seniorId, ...people.assignedStaffIds], actorId);
  await notifyTax(tx, job, "JOB_ASSIGNED", ids, `New tax job ${job.name} - you are on this client's team.`);
}

// Admin has the client's documents: the supervising Manager is told.
export async function notifyTaxDocsReceived(tx: Tx, actorId: string, job: TaxJobRef, people: TaxPeople) {
  await notifyTax(tx, job, "DOCS_RECEIVED", others([people.managerId], actorId), `Documents received for ${job.name}.`);
}

// Moving to Manager Review is the Manager's turn; moving to Partner Review is the Partner's.
export async function notifyTaxStageChange(tx: Tx, actorId: string, job: TaxJobRef, people: TaxPeople, to: TaxStage) {
  await closeTaxTurns(tx, job.id);
  if (to === "MANAGER_REVIEW") {
    await notifyTax(tx, job, "MANAGER_REVIEW", others([people.managerId], actorId), `${job.name} is at Manager Review - your turn.`);
  }
  if (to === "PARTNER_REVIEW") {
    await notifyTax(
      tx,
      job,
      "PARTNER_REVIEW",
      others([people.partnerId, ...people.signingPartnerIds], actorId),
      `${job.name} is at Partner Review - your turn.`,
    );
  }
}
