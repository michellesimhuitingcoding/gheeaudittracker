import type { Prisma } from "@/generated/prisma/client";
import { managersToTell } from "@/lib/clients/managers";
import type { PaymentStatus } from "@/generated/prisma/enums";
import { PAYMENT_STATUS_LABELS } from "@/lib/clients/options";

// Billing is done outside the app, so the app can only tell from the payment status and from a bill
// sent to Admin that has not been marked billed.
export async function outstandingBill(tx: Prisma.TransactionClient, clientId: string, paymentStatus: PaymentStatus): Promise<string | null> {
  const waiting = await tx.timeBilling.count({
    where: { billedAt: null, OR: [{ job: { clientId } }, { taxJob: { clientId } }] },
  });
  const reasons = [
    ...(paymentStatus === "PAID" ? [] : [`payment status is ${PAYMENT_STATUS_LABELS[paymentStatus]}`]),
    ...(waiting > 0 ? ["a bill is still waiting for Admin to raise"] : []),
  ];
  return reasons.length > 0 ? reasons.join(" and ") : null;
}

// Tells the company's Manager that it is being closed with a bill outstanding.
export async function notifyOutstandingBill(
  tx: Prisma.TransactionClient,
  actorId: string,
  client: { id: string; name: string; managerId: string | null },
  closing: string,
  reason: string,
) {
  const told = (await managersToTell(tx, client)).filter((id) => id !== actorId);
  if (told.length === 0) return;
  await tx.notification.createMany({
    data: told.map((recipientId) => ({
      recipientId,
      clientId: client.id,
      kind: "OUTSTANDING_BILL" as const,
      message: `${client.name} is being set to ${closing}, and ${reason}.`,
    })),
  });
}

export const confirmOutstandingError = (reason: string) => ({
  confirmOutstanding: [`This company has an outstanding bill: ${reason}. Tick the box to go ahead, and its Manager will be told.`],
});
