import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { assignJobTeam } from "@/lib/jobs/team";

type Person = { id: string; role: Role };
let manager: Person, pic: Person, helper: Person, other: Person, outsider: Person, partner: Person;
let clientId: string, jobId: string;

async function staff(role: Role): Promise<Person> {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `TM-${id}`, name: `TM ${role} ${id}`, email: `tm-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}

beforeAll(async () => {
  [manager, pic, helper, other, outsider, partner] = await Promise.all([staff("MANAGER"), staff("SENIOR_1"), staff("JUNIOR_1"), staff("JUNIOR_2"), staff("SENIOR_2"), staff("PARTNER")]);
  const client = await db.client.create({
    data: { name: `Team Co ${randomUUID().slice(0, 8)}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, services: ["AUDIT"], ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: pic.id },
  });
  clientId = client.id;
  jobId = (await db.auditJob.create({ data: { clientId, year: 2026, createdById: manager.id } })).id;
});

describe("assisting staff on a job (database)", () => {
  it("lets the person in charge add helpers, tells the Manager, and nothing more", async () => {
    const team = (assignedStaffIds: string[], seniorId = pic.id) => ({ seniorId, assignedStaffIds });
    expect(await assignJobTeam(outsider, { jobId }, team([helper.id]))).toMatchObject({ ok: false });
    expect(await assignJobTeam(pic, { jobId }, team([helper.id], outsider.id))).toMatchObject({ ok: false });
    const started = new Date();
    expect(await assignJobTeam(pic, { jobId }, team([helper.id]))).toMatchObject({ ok: true });
    const after = await db.client.findUniqueOrThrow({ where: { id: clientId }, include: { assignedStaff: true } });
    expect(after.assignedStaff.map((row) => row.staffId)).toEqual([helper.id]);
    const fyi = await db.notification.findMany({ where: { recipientId: manager.id, clientId, kind: "JOB_ASSIGNED", createdAt: { gte: started } } });
    expect(fyi).toHaveLength(1);
    expect(fyi[0].message).toContain("added");
    expect(await db.notification.count({ where: { recipientId: helper.id, clientId, kind: "JOB_ASSIGNED" } })).toBe(1);

    // Taking someone off is the Manager's call.
    expect(await assignJobTeam(pic, { jobId }, team([other.id]))).toMatchObject({ ok: false });
    expect(await assignJobTeam(pic, { jobId }, team([helper.id, other.id]))).toMatchObject({ ok: true });
    expect(await assignJobTeam(manager, { jobId }, team([other.id]))).toMatchObject({ ok: true });
    expect(await db.notification.count({ where: { recipientId: manager.id, clientId, kind: "JOB_ASSIGNED", createdAt: { gte: started } } })).toBe(2);
  });
});
