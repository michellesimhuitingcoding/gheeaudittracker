import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";

// Wrong passwords in a row before an account locks. Only the Master Admin unlocks it.
export const MAX_FAILED_LOGINS = 5;

export const LOCKED_CODE = "ACCOUNT_LOCKED";
export const LOCKED_MESSAGE = "This account is locked. Ask the Master Admin to unlock it.";

// Counts one wrong password. At the limit the account locks, a request lands in the Master Admin's
// bell, and the lock is written to the audit log. Returns whether the account is now locked.
export async function recordFailedLogin(staffId: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const row = await tx.staff.update({ where: { id: staffId }, data: { failedLogins: { increment: 1 } }, select: { failedLogins: true, lockedAt: true } });
    if (row.lockedAt) return true;
    if (row.failedLogins < MAX_FAILED_LOGINS) return false;
    await tx.staff.update({ where: { id: staffId }, data: { lockedAt: new Date() } });
    if ((await tx.passwordResetRequest.count({ where: { staffId, resolvedAt: null } })) === 0) {
      await tx.passwordResetRequest.create({ data: { staffId } });
    }
    await recordAudit(tx, { action: "ACCOUNT_LOCKED", entityType: "Staff", entityId: staffId, detail: `${MAX_FAILED_LOGINS} wrong passwords in a row` });
    return true;
  });
}

// A correct password starts the count again.
export async function clearFailedLogins(staffId: string): Promise<void> {
  await db.staff.updateMany({ where: { id: staffId, failedLogins: { gt: 0 } }, data: { failedLogins: 0 } });
}

// The Master Admin lifts the lock without changing the password.
export async function unlockStaff(actorId: string, staffId: string) {
  return db.$transaction(async (tx) => {
    const row = await tx.staff.findUnique({ where: { id: staffId }, select: { lockedAt: true } });
    if (!row) return { ok: false as const, error: "Staff member not found." };
    if (!row.lockedAt) return { ok: true as const, message: "This account is not locked." };
    await tx.staff.update({ where: { id: staffId }, data: { lockedAt: null, failedLogins: 0 } });
    await tx.passwordResetRequest.updateMany({ where: { staffId, resolvedAt: null }, data: { resolvedAt: new Date(), resolvedById: actorId } });
    await recordAudit(tx, { action: "ACCOUNT_UNLOCKED", actorId, entityType: "Staff", entityId: staffId });
    return { ok: true as const, message: "Account unlocked." };
  });
}
