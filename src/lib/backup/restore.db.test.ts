import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { restorePhrase } from "@/lib/backup/files";
import { restoreBackup, testRestore } from "@/lib/backup/restore";
import { createBackup } from "@/lib/backup/service";
import { db } from "@/lib/db";

let dir: string;
const started = new Date();
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "ghee-restore-"));
  process.env.BACKUP_DIR = dir;
});
afterAll(async () => {
  delete process.env.BACKUP_DIR;
  await rm(dir, { recursive: true, force: true });
});

const person = (label: string) => {
  const id = randomUUID().slice(0, 8);
  return db.staff.create({ data: { staffId: `RS-${id}`, name: `${label} ${id}`, email: `rs-${id}@example.com`, role: "JUNIOR_1", passwordHash: "x" } });
};

// Each test runs real pg_dump and pg_restore several times (measured about 1 to 1.5 seconds each on a 4 MB database),
// so one test legitimately takes about 5 seconds. The app's own 10 minute limit on these tools is not affected.
describe("restoring a backup (database)", { timeout: 60_000 }, () => {
  it("tests a backup in a spare database without touching the live data, and refuses a bad file name", async () => {
    const before = await person("Before");
    const name = await createBackup(new Date("2026-12-18T01:00:00Z"));
    const after = await person("After");
    const master = await db.staff.create({ data: { staffId: `RS-${randomUUID().slice(0, 8)}`, name: "Master", email: `${randomUUID()}@example.com`, role: "MASTER_ADMIN", passwordHash: "x" } });

    const tested = await testRestore(master, name);
    expect(tested).toMatchObject({ ok: true });
    expect(tested.ok && tested.message).toContain("Test restore passed");
    expect(await db.staff.count({ where: { id: { in: [before.id, after.id] } } })).toBe(2);
    expect(await db.auditLog.count({ where: { action: "BACKUP_RESTORE_TESTED", entityId: name, at: { gte: started } } })).toBe(1);
    expect(await testRestore(master, "../../etc/passwd")).toMatchObject({ ok: false });
    const spare = await db.$queryRaw<{ datname: string }[]>`SELECT datname FROM pg_database WHERE datname LIKE 'ghee_restore_test_%'`;
    expect(spare).toEqual([]);
  });

  it("needs the typed phrase, then puts the backup back and keeps a safety copy", async () => {
    const before = await person("Kept");
    const name = await createBackup(new Date("2026-12-18T02:00:00Z"));
    const after = await person("Lost");
    const master = { id: "none", name: "Master Admin" };

    expect(await restoreBackup(master, name, "restore")).toMatchObject({ ok: false });
    expect(await db.staff.count({ where: { id: after.id } })).toBe(1);

    const result = await restoreBackup(master, name, restorePhrase(name));
    expect(result).toMatchObject({ ok: true });
    expect(await db.staff.count({ where: { id: before.id } })).toBe(1);
    expect(await db.staff.count({ where: { id: after.id } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "BACKUP_RESTORED", entityId: name, at: { gte: started } } })).toBe(1);
    // The audit log is still append-only after a restore.
    await expect(db.$executeRaw`UPDATE "AuditLog" SET detail = 'x'`).rejects.toThrow();
  });

  it("includes saved job plans: the plan made before the backup comes back, the one made after goes, and the test restore reports them", async () => {
    const id = randomUUID().slice(0, 8);
    const manager = await db.staff.create({ data: { staffId: `RP-${id}`, name: `Plan Manager ${id}`, email: `rp-${id}@example.com`, role: "MANAGER", passwordHash: "x" } });
    const client = await db.client.create({ data: { name: `Plan Co ${id}`, entityType: "SDN_BHD", regNo: `RP${id}`, fyeDay: 31, fyeMonth: 12, ownerId: manager.id, services: ["AUDIT"] } });
    const plan = (note: string) => db.jobPlan.create({ data: { clientId: client.id, periodEnd: new Date("2027-12-31T00:00:00Z"), assignedStaffIds: [], note, authorisedById: manager.id } });
    const kept = await plan("kept");
    const name = await createBackup(new Date("2026-12-18T03:00:00Z"));
    const lost = await plan("lost");

    const tested = await testRestore(manager, name);
    expect(tested).toMatchObject({ ok: true });
    expect(tested.ok && tested.message).toContain("saved job plans");
    expect(tested.ok && tested.message).toContain("rollover ledger entries");
    expect(await db.jobPlan.count({ where: { clientId: client.id } })).toBe(2);

    expect(await restoreBackup({ id: "none", name: "Master Admin" }, name, "wrong phrase")).toMatchObject({ ok: false });
    expect(await db.jobPlan.count({ where: { clientId: client.id } })).toBe(2);
    expect(await restoreBackup({ id: "none", name: "Master Admin" }, name, restorePhrase(name))).toMatchObject({ ok: true });
    expect(await db.jobPlan.findMany({ where: { clientId: client.id }, select: { id: true, note: true } })).toEqual([{ id: kept.id, note: "kept" }]);
    expect(await db.jobPlan.count({ where: { id: lost.id } })).toBe(0);
  });

  it("refuses a backup from a different version of the app, and changes nothing", async () => {
    const name = await createBackup(new Date("2026-12-18T03:00:00Z"));
    await db.$executeRaw`INSERT INTO "_prisma_migrations" (id, checksum, migration_name, started_at, finished_at, applied_steps_count) VALUES ('rs-fake', 'x', '29990101000000_future', now(), now(), 1)`;
    try {
      const marker = await person("Stays");
      expect(await restoreBackup({ id: "none", name: "Master" }, name, restorePhrase(name))).toMatchObject({ ok: false, error: expect.stringContaining("different version") });
      expect(await db.staff.count({ where: { id: marker.id } })).toBe(1);
    } finally {
      await db.$executeRaw`DELETE FROM "_prisma_migrations" WHERE id = 'rs-fake'`;
    }
  });
});
