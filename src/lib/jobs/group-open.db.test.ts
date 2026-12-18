import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { openGroup, openedToday, undoOpenedJob } from "@/lib/jobs/group-open";
import { todayInMyt } from "@/lib/format";

type Person = { id: string; role: Role };
let manager: Person, other: Person, pic1: Person, pic2: Person, helper: Person, existing: Person;
const ids: string[] = [];

async function staff(role: Role): Promise<Person> {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `GO-${id}`, name: `GO ${role} ${id}`, email: `go-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
async function company(managerId: string, extra: object = {}) {
  const client = await db.client.create({
    data: { name: `Group Co ${randomUUID().slice(0, 6)}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, services: ["AUDIT", "TAX"], ownerId: managerId, managerId, ...extra },
  });
  ids.push(client.id);
  return client;
}

beforeAll(async () => {
  [manager, other, pic1, pic2, helper, existing] = await Promise.all([staff("MANAGER"), staff("MANAGER"), staff("SENIOR_1"), staff("SENIOR_2"), staff("JUNIOR_1"), staff("JUNIOR_2")]);
});

describe("opening jobs as a group (database)", () => {
  it("opens each company's own job, sets the people once, skips what exists and refuses others' companies", async () => {
    const a = await company(manager.id, { seniorId: pic1.id });
    const b = await company(manager.id);
    const c = await company(manager.id, { seniorId: pic1.id, assignedStaff: { create: [{ staffId: existing.id }] } });
    const theirs = await company(other.id);
    const d = await company(manager.id, { seniorId: pic1.id, assignedStaff: { create: [{ staffId: existing.id }] } });
    await db.auditJob.create({ data: { clientId: c.id, year: 2026, createdById: manager.id } });

    const result = await openGroup(manager, {
      items: [
        { clientId: a.id, year: 2026, form: null, seniorId: "" },
        { clientId: b.id, year: 2026, form: null, seniorId: pic2.id },
        { clientId: c.id, year: 2026, form: null, seniorId: "" },
        { clientId: d.id, year: 2026, form: null, seniorId: "" },
        { clientId: a.id, year: 2026, form: null, seniorId: "" },
        { clientId: theirs.id, year: 2026, form: null, seniorId: "" },
        { clientId: a.id, year: 2026, form: "CP204", seniorId: "" },
      ],
      assignedStaffIds: [helper.id],
      counts: ["STOCK"],
    });
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.message).toContain("Opened 4 jobs.");
    expect(result.ok && result.message).toContain("Skipped 1 that already exists");
    expect(result.ok && result.message).toContain("only the client's Manager");

    // Each company has its own job.
    expect(await db.auditJob.count({ where: { clientId: { in: [a.id, b.id, c.id, d.id] }, year: 2026 } })).toBe(4);
    expect(await db.auditJob.count({ where: { clientId: theirs.id } })).toBe(0);
    // Counts go on the new audit jobs only.
    expect(await db.auditJob.findFirstOrThrow({ where: { clientId: a.id, year: 2026 } })).toMatchObject({ needsStockCount: true, needsCashCount: false });
    expect(await db.taxJob.count({ where: { clientId: a.id, form: "CP204" } })).toBe(1);
    // A row's person in charge wins; blank keeps the company's own; helpers are added to those it already has.
    const after = await db.client.findMany({ where: { id: { in: [a.id, b.id, c.id, d.id] } }, include: { assignedStaff: true } });
    const get = (id: string) => after.find((client) => client.id === id)!;
    expect(get(a.id).seniorId).toBe(pic1.id);
    expect(get(b.id).seniorId).toBe(pic2.id);
    expect(get(d.id).assignedStaff.map((row) => row.staffId).sort()).toEqual([existing.id, helper.id].sort());
    // A skipped duplicate changes nothing.
    expect(get(c.id).assignedStaff.map((row) => row.staffId)).toEqual([existing.id]);
    // Opening the same group again makes nothing new.
    expect(await openGroup(manager, { items: [{ clientId: b.id, year: 2026, form: null, seniorId: "" }], assignedStaffIds: [], counts: [] })).toMatchObject({ ok: true });
    expect(await db.auditJob.count({ where: { clientId: b.id } })).toBe(1);
  });

  it("refuses an empty group and one over the limit", async () => {
    expect(await openGroup(manager, { items: [], assignedStaffIds: [], counts: [] })).toMatchObject({ ok: false });
    const many = Array.from({ length: 101 }, (_, index) => ({ clientId: `x${index}`, year: 2026, form: null, seniorId: "" }));
    expect(await openGroup(manager, { items: many, assignedStaffIds: [], counts: [] })).toMatchObject({ ok: false });
  });

  it("undoes a job opened today only while nothing has been done on it", async () => {
    const a = await company(manager.id, { seniorId: pic1.id });
    const b = await company(manager.id, { seniorId: pic1.id });
    await openGroup(manager, { items: [{ clientId: a.id, year: 2027, form: null, seniorId: "" }, { clientId: b.id, year: 2027, form: null, seniorId: "" }], assignedStaffIds: [], counts: [] });
    const jobA = await db.auditJob.findFirstOrThrow({ where: { clientId: a.id, year: 2027 } });
    const jobB = await db.auditJob.findFirstOrThrow({ where: { clientId: b.id, year: 2027 } });
    expect((await openedToday(manager)).map((row) => row.id)).toEqual(expect.arrayContaining([jobA.id, jobB.id]));

    await db.timesheetEntry.create({ data: { staffId: pic1.id, jobId: jobB.id, date: new Date(`${todayInMyt()}T00:00:00Z`), hours: 1, category: "WORK", note: "n" } });
    const started = new Date();
    expect(await undoOpenedJob(other, "audit", jobA.id)).toMatchObject({ ok: false });
    expect(await undoOpenedJob(manager, "audit", jobA.id, new Date(Date.now() + 36 * 3_600_000))).toMatchObject({ ok: false });
    expect(await undoOpenedJob(manager, "audit", jobB.id)).toMatchObject({ ok: false });
    expect(await db.auditJob.count({ where: { id: jobB.id } })).toBe(1);
    expect(await undoOpenedJob(manager, "audit", jobA.id)).toMatchObject({ ok: true });
    expect(await db.auditJob.count({ where: { id: jobA.id } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "JOB_OPENING_UNDONE", entityId: jobA.id, at: { gte: started } } })).toBe(1);
  });
});
