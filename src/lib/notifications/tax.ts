import type { Prisma } from "@/generated/prisma/client";
import type { NotificationKind, Role, TaxStage } from "@/generated/prisma/enums";
import { BILLING_ROLES, PRINTING_ROLES } from "@/lib/jobs/stages";
import { DEADLINE_KINDS, TURN_KINDS } from "@/lib/notifications/rules";
import { TAX_STAGE_LABELS } from "@/lib/tax/forms";

type Tx = Prisma.TransactionClient;

// A tax job as the people notified see it: its client and a readable name.
export type TaxJobRef = { id: string; clientId: string; name: string };

export type TaxPeople = {
  managerId: string | null;
  jointManagerIds?: string[];
  partnerId: string | null;
  seniorId: string | null;
  signingPartnerIds: string[];
  assignedStaffIds: string[];
};

// The primary Manager and the joint Managers are told together.
const managers = (people: TaxPeople): (string | null)[] => [people.managerId, ...(people.jointManagerIds ?? [])];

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
export async function notifyTaxNote(tx: Tx, actorId: string, job: TaxJobRef, people: TaxPeople, author: string, body: string) {
  const text = body.length > 120 ? `${body.slice(0, 117)}…` : body;
  await notifyTax(tx, job, "NOTE_ADDED", others([...managers(people), people.seniorId, ...people.assignedStaffIds], actorId), `${job.name} note from ${author}: ${text}`);
}

export async function notifyTaxDocsReceived(tx: Tx, actorId: string, job: TaxJobRef, people: TaxPeople) {
  await notifyTax(tx, job, "DOCS_RECEIVED", others(managers(people), actorId), `Documents received for ${job.name}.`);
}

// One closing step is done: that role's open turn notices on the job are closed, the other role's stay open.
export function closeTaxClosingTurns(tx: Tx, taxJobId: string, roles: readonly Role[]) {
  return tx.notification.updateMany({
    where: { taxJobId, kind: { in: TURN_KINDS }, closedAt: null, recipient: { role: { in: [...roles] } } },
    data: { closedAt: new Date() },
  });
}

// Moving to Manager Review is the Manager's turn; moving to Partner Review is the Partner's.
export async function notifyTaxStageChange(
  tx: Tx,
  actorId: string,
  job: TaxJobRef,
  people: TaxPeople,
  to: TaxStage,
  stage: { name: string; formC: boolean } = { name: TAX_STAGE_LABELS[to], formC: false },
) {
  await closeTaxTurns(tx, job.id);
  // Those whose turn it now is get an action below; the Manager and the rest of the team hear of the move.
  const staffIds = [people.seniorId, ...people.assignedStaffIds];
  const acting =
    to === "MANAGER_REVIEW" || to === "FINALISATION"
      ? managers(people)
      : to === "PARTNER_REVIEW"
        ? [people.partnerId, ...people.signingPartnerIds]
        : to === "CLIENT_OK" && stage.formC
          ? staffIds
          : [];
  await notifyTax(tx, job, "STAGE_CHANGED", others([...managers(people), ...staffIds], actorId).filter((id) => !acting.includes(id)), `${job.name} moved to ${stage.name}.`);
  if (to === "FINALISATION") {
    await notifyTax(tx, job, "YOUR_TURN", others(managers(people), actorId), `${job.name} is at Finalisation - your turn.`);
  }
  if (to === "CLIENT_OK" && stage.formC) {
    await notifyTax(tx, job, "YOUR_TURN", others(staffIds, actorId), `${job.name} is ready for the client's signature - your turn.`);
  }
  // Filed: the return's due date has been met. Done: so has the MITRS date.
  if (to === "FILED" || to === "DONE") {
    await tx.notification.updateMany({ where: { taxJobId: job.id, kind: { in: DEADLINE_KINDS }, closedAt: null }, data: { closedAt: new Date() } });
  }
  // The closing steps: Audit Admin prints, Admin bills, and the person in charge confirms the despatch.
  if (to === "PRINTING") {
    const activeIn = async (roles: readonly Role[]) =>
      (await tx.staff.findMany({ where: { active: true, role: { in: [...roles] } }, select: { id: true } })).map((row) => row.id);
    await notifyTax(tx, job, "YOUR_TURN", others(await activeIn(PRINTING_ROLES), actorId), `${job.name} is ready for printing - your turn.`);
    await notifyTax(tx, job, "YOUR_TURN", others(await activeIn(BILLING_ROLES), actorId), `${job.name} is ready for billing - your turn.`);
  }
  if (to === "DESPATCH") {
    const staff = people.seniorId ? [people.seniorId] : people.assignedStaffIds;
    await notifyTax(tx, job, "YOUR_TURN", others(staff, actorId), `${job.name} is at ${TAX_STAGE_LABELS[to]} - please record the despatch.`);
  }
  if (to === "MANAGER_REVIEW") {
    await notifyTax(tx, job, "MANAGER_REVIEW", others(managers(people), actorId), `${job.name} is at Manager Review - your turn.`);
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
