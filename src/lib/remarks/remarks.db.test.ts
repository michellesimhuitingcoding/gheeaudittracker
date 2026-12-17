import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createAuditJob } from "@/lib/jobs/service";
import { addRemark, requestRemark } from "@/lib/remarks/service";

type Person = { id: string; role: Role };
let manager: Person, senior: Person, junior: Person, outsider: Person;
let clientId: string;

async function staff(role: Role): Promise<Person> {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `RM-${id}`, name: `RM ${id}`, email: `rm-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}

beforeAll(async () => {
  manager = await staff("MANAGER");
  senior = await staff("SENIOR_1");
  junior = await staff("JUNIOR_1");
  outsider = await staff("JUNIOR_2");
  clientId = (
    await db.client.create({
      data: { name: `Remark Co ${randomUUID().slice(0, 8)}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, services: ["AUDIT"], ownerId: manager.id, managerId: manager.id },
    })
  ).id;
});

describe("remarks (database)", () => {
  it("sets who handles the client when the job is opened", async () => {
    const bad = await createAuditJob(manager, clientId, { year: 2025, team: { seniorId: manager.id, assignedStaffIds: [] } });
    expect(bad).toMatchObject({ ok: false });
    expect(await createAuditJob(manager, clientId, { year: 2025, team: { seniorId: senior.id, assignedStaffIds: [junior.id] } })).toMatchObject({ ok: true });
    const client = await db.client.findUniqueOrThrow({ where: { id: clientId }, include: { assignedStaff: true } });
    expect(client.seniorId).toBe(senior.id);
    expect(client.assignedStaff.map((row) => row.staffId)).toEqual([junior.id]);
  });

  it("asks the handlers and tells the asker when answered", async () => {
    expect(await requestRemark(outsider, clientId)).toMatchObject({ ok: false });
    expect(await requestRemark(manager, clientId)).toMatchObject({ ok: true });
    expect(await db.notification.count({ where: { clientId, kind: "REMARK_REQUESTED", closedAt: null } })).toBe(2);
    expect(await addRemark(outsider, clientId, "hello")).toMatchObject({ ok: false });
    expect(await addRemark(junior, clientId, " ")).toMatchObject({ ok: false });
    expect(await addRemark(junior, clientId, "Waiting for bank statements")).toMatchObject({ ok: true });
    expect(await db.notification.count({ where: { clientId, kind: "REMARK_REQUESTED", closedAt: null } })).toBe(0);
    expect(await db.notification.count({ where: { clientId, kind: "REMARK_ADDED", recipientId: manager.id } })).toBe(1);
    expect(await db.remarkRequest.count({ where: { clientId, answeredAt: null } })).toBe(0);
  });
});
