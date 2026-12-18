import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { MAX_FAILED_LOGINS, clearFailedLogins, recordFailedLogin, unlockStaff } from "@/lib/login-lock";
import { resetStaffPassword } from "@/lib/staff-service";

const staff = async (role: Role = "JUNIOR_1") => {
  const id = randomUUID().slice(0, 8);
  return db.staff.create({ data: { staffId: `LK-${id}`, name: `LK ${id}`, email: `lk-${id}@example.com`, role, passwordHash: "x" } });
};

describe("the log-in lock (database)", () => {
  it("locks after five wrong passwords in a row, asks the Master Admin, and writes it to the audit log", async () => {
    const person = await staff();
    for (let attempt = 1; attempt < MAX_FAILED_LOGINS; attempt += 1) expect(await recordFailedLogin(person.id)).toBe(false);
    expect(await recordFailedLogin(person.id)).toBe(true);
    const locked = await db.staff.findUniqueOrThrow({ where: { id: person.id } });
    expect(locked.lockedAt).not.toBeNull();
    expect(await db.passwordResetRequest.count({ where: { staffId: person.id, resolvedAt: null } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: person.id, action: "ACCOUNT_LOCKED" } })).toBe(1);
    // More wrong tries do not stack up requests or entries.
    await recordFailedLogin(person.id);
    expect(await db.passwordResetRequest.count({ where: { staffId: person.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: person.id, action: "ACCOUNT_LOCKED" } })).toBe(1);
  });

  it("starts the count again after a right password", async () => {
    const person = await staff();
    await recordFailedLogin(person.id);
    await recordFailedLogin(person.id);
    await clearFailedLogins(person.id);
    expect((await db.staff.findUniqueOrThrow({ where: { id: person.id } })).failedLogins).toBe(0);
    for (let attempt = 1; attempt < MAX_FAILED_LOGINS; attempt += 1) await recordFailedLogin(person.id);
    expect((await db.staff.findUniqueOrThrow({ where: { id: person.id } })).lockedAt).toBeNull();
  });

  it("unlocks, and a new password unlocks too", async () => {
    const master = await staff("MASTER_ADMIN");
    const first = await staff();
    for (let attempt = 0; attempt < MAX_FAILED_LOGINS; attempt += 1) await recordFailedLogin(first.id);
    expect(await unlockStaff(master.id, first.id)).toMatchObject({ ok: true, message: "Account unlocked." });
    const opened = await db.staff.findUniqueOrThrow({ where: { id: first.id } });
    expect([opened.lockedAt, opened.failedLogins]).toEqual([null, 0]);
    expect(await db.passwordResetRequest.count({ where: { staffId: first.id, resolvedAt: null } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityId: first.id, action: "ACCOUNT_UNLOCKED", actorId: master.id } })).toBe(1);

    const second = await staff();
    for (let attempt = 0; attempt < MAX_FAILED_LOGINS; attempt += 1) await recordFailedLogin(second.id);
    expect(await resetStaffPassword(master.id, second.id, "12345678")).toMatchObject({ ok: true });
    expect((await db.staff.findUniqueOrThrow({ where: { id: second.id } })).lockedAt).toBeNull();
  });
});
