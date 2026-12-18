import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { openJobs } from "@/lib/jobs/open";

const staff = async (role: Role) => {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `OJ-${id}`, name: `OJ ${id}`, email: `oj-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
};

describe("open jobs (database)", () => {
  it("lets the Manager open the audit and tax jobs together and assign staff", async () => {
    const manager = await staff("MANAGER");
    const junior = await staff("JUNIOR_1");
    const helper = await staff("JUNIOR_2");
    const client = await db.client.create({
      data: { name: `Open Co ${randomUUID().slice(0, 8)}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, services: ["AUDIT", "TAX"] },
    });
    const input = { year: "2027", audit: true, forms: ["CP204"], team: { seniorId: junior.id, assignedStaffIds: [helper.id] } };

    expect(await openJobs(junior, client.id, input)).toMatchObject({ ok: false });
    expect(await openJobs(await staff("MASTER_ADMIN"), client.id, input)).toMatchObject({ ok: false });
    expect(await openJobs(manager, client.id, { ...input, audit: false, forms: [] })).toMatchObject({ ok: false });
    expect(await openJobs(manager, client.id, input)).toMatchObject({ ok: true });
    expect(await db.auditJob.count({ where: { clientId: client.id, year: 2027 } })).toBe(1);
    expect(await db.taxJob.count({ where: { clientId: client.id, form: "CP204" } })).toBe(1);
    const after = await db.client.findUniqueOrThrow({ where: { id: client.id }, include: { assignedStaff: true } });
    expect(after.seniorId).toBe(junior.id);
    expect(after.assignedStaff.map((row) => row.staffId)).toEqual([helper.id]);
    const more = { year: "2027", audit: false, forms: ["FORM_E", "OTHER"], title: "Stamp duty" };
    expect(await openJobs(manager, client.id, more)).toMatchObject({ ok: true });
    expect(await db.taxJob.count({ where: { clientId: client.id, form: { in: ["FORM_E", "OTHER"] } } })).toBe(2);
    // A new audit job starts with every count off, unless the Manager ticks one when opening it.
    expect(await db.auditJob.findFirstOrThrow({ where: { clientId: client.id, year: 2027 } })).toMatchObject({ needsStockCount: false, needsCashCount: false, needsPpeSighting: false });
    expect(await openJobs(manager, client.id, { year: "2028", audit: true, forms: [], counts: ["STOCK", "PPE"] })).toMatchObject({ ok: true });
    expect(await db.auditJob.findFirstOrThrow({ where: { clientId: client.id, year: 2028 } })).toMatchObject({ needsStockCount: true, needsCashCount: false, needsPpeSighting: true });
    // Opening them again says they exist and makes nothing new.
    expect(await openJobs(manager, client.id, input)).toMatchObject({ ok: false });
  });
});
