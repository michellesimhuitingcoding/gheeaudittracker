import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { despatchWaitingOn } from "@/lib/home/despatch-waiting";

type Person = { id: string; role: Role };
let manager: Person, senior: Person, junior: Person, otherManager: Person;

async function staff(role: Role): Promise<Person> {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `DW-${id}`, name: `DW ${role} ${id}`, email: `dw-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}

beforeAll(async () => {
  [manager, senior, junior, otherManager] = await Promise.all((["MANAGER", "SENIOR_1", "JUNIOR_1", "MANAGER"] as Role[]).map(staff));
});

const at = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("jobs waiting to be despatched, on Home (database)", () => {
  it("lists them for the company's Manager and person in charge only, until despatch is dealt with", async () => {
    const co = await db.client.create({
      data: { name: `DW Co ${randomUUID().slice(0, 6)}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, services: ["AUDIT", "TAX"], ownerId: manager.id, managerId: manager.id, seniorId: senior.id, assignedStaff: { create: [{ staffId: junior.id }] } },
    });
    const audit = await db.auditJob.create({ data: { clientId: co.id, year: 2026, stage: "DESPATCH", createdById: manager.id } });
    await db.auditStageChange.create({ data: { jobId: audit.id, fromStage: "BILL", toStage: "DESPATCH", byId: manager.id, at: at("2027-01-10"), progressNote: "Done.", hours: 0, nextAction: "None" } });
    const tax = await db.taxJob.create({ data: { clientId: co.id, form: "FORM_C", periodEnd: at("2026-12-31"), stage: "DONE", createdById: manager.id } });
    await db.taxStageChange.create({ data: { jobId: tax.id, fromStage: "FILED", toStage: "DONE", byId: manager.id, at: at("2027-01-20"), progressNote: "Done.", hours: 0, nextAction: "None" } });
    const old = await db.auditJob.create({ data: { clientId: co.id, year: 2025, stage: "DESPATCH", createdById: manager.id } });
    await db.auditStageChange.create({ data: { jobId: old.id, fromStage: "BILL", toStage: "DESPATCH", byId: manager.id, at: at("2026-06-01"), progressNote: "Done.", hours: 0, nextAction: "None" } });

    const now = at("2027-02-01");
    const forManager = await despatchWaitingOn(manager, now);
    expect(forManager.map((item) => item.key)).toEqual([`da-${audit.id}`, `dt-${tax.id}`]);
    expect(forManager.map((item) => item.days)).toEqual([22, 12]);
    expect((await despatchWaitingOn(senior, now)).length).toBe(2);
    // Assisting staff and other Managers are not shown the line.
    expect(await despatchWaitingOn(junior, now)).toEqual([]);
    expect(await despatchWaitingOn(otherManager, now)).toEqual([]);

    await db.auditJob.update({ where: { id: audit.id }, data: { despatchedAt: at("2027-01-15"), despatchMethod: "BY_COMPANY" } });
    await db.taxJob.update({ where: { id: tax.id }, data: { noDespatch: true } });
    expect(await despatchWaitingOn(manager, now)).toEqual([]);
  });
});
