import { db } from "@/lib/db";

export type PaymentChange = { at: Date; by: string; from: string; to: string };

// Reads a CLIENT_UPDATED audit entry for a payment status change. Values are stored as the labels shown to staff.
export function paymentChangeOf(changes: unknown): { from: string; to: string } | null {
  if (typeof changes !== "object" || changes === null || Array.isArray(changes)) return null;
  const change = (changes as Record<string, unknown>).paymentStatus;
  if (typeof change !== "object" || change === null) return null;
  const { from, to } = change as Record<string, unknown>;
  return typeof from === "string" && typeof to === "string" ? { from, to } : null;
}

// No new table: the history is the audit log, which cannot be edited or deleted.
export async function paymentHistory(clientId: string, take = 20): Promise<PaymentChange[]> {
  const rows = await db.auditLog.findMany({
    where: { entityType: "Client", entityId: clientId, action: "CLIENT_UPDATED" },
    orderBy: { at: "desc" },
    take: 200,
    select: { at: true, changes: true, actor: { select: { name: true } } },
  });
  return rows.flatMap((row) => {
    const change = paymentChangeOf(row.changes);
    return change ? [{ at: row.at, by: row.actor?.name ?? "System", ...change }] : [];
  }).slice(0, take);
}
