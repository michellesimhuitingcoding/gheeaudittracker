import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { quickUpdate } from "@/lib/quick-update/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, senior: Person, outsider: Person;
let clientId: string, auditJobId: string, taxJobId: string;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({
    data: { staffId: `Q-${id}`, name, email: `q-${id}@example.com`, role, passwordHash: "x" },
  });
  return { id: member.id, role };
}

beforeAll(async () => {
  manager = await staff("MANAGER", "Quick Manager");
  partner = await staff("PARTNER", "Quick Partner");
  senior = await staff("SENIOR_1", "Quick Senior");
  outsider = await staff("SENIOR_1", "Quick Outsider");
  const client = await db.client.create({
    data: {
      name: `Quick Co ${tag()}`,
      entityType: "SDN_BHD",
      fyeDay: 31,
      fyeMonth: 12,
      ownerId: manager.id,
      managerId: manager.id,
      partnerId: partner.id,
      seniorId: senior.id,
      services: ["AUDIT", "TAX"],
    },
  });
  clientId = client.id;
  auditJobId = (await db.auditJob.create({ data: { clientId, year: 2026, createdById: manager.id } })).id;
  taxJobId = (await db.taxJob.create({ data: { clientId, form: "FORM_C", periodEnd: new Date("2026-12-31"), createdById: manager.id } })).id;
});

describe("quick update (database)", () => {
  it("saves the note, today's hours and the check-in on an audit job in one step", async () => {
    const result = await quickUpdate(senior, { kind: "audit", id: auditJobId }, { note: "Fieldwork done", hours: "3.5" });
    expect(result).toEqual({ ok: true, message: "Saved: hours logged, note added, checked in." });

    const entry = await db.timesheetEntry.findFirstOrThrow({ where: { staffId: senior.id, jobId: auditJobId } });
    expect(entry).toMatchObject({ category: "WORK", note: "Fieldwork done" });
    expect(Number(entry.hours)).toBe(3.5);
    expect(entry.date.toISOString().slice(0, 10)).toBe(todayInMyt());
    expect(await db.internalNote.count({ where: { jobId: auditJobId, authorId: senior.id, body: "Fieldwork done" } })).toBe(1);
    expect(await db.jobCheckIn.count({ where: { jobId: auditJobId, staffId: senior.id } })).toBe(1);

    // A second update the same day does not check in twice.
    expect(await quickUpdate(senior, { kind: "audit", id: auditJobId }, { note: "Review points", hours: "" })).toEqual({
      ok: true,
      message: "Saved: note added.",
    });
    expect(await db.jobCheckIn.count({ where: { jobId: auditJobId, staffId: senior.id } })).toBe(1);
  });

  it("logs hours to a tax job and tags the note with the form", async () => {
    expect(await quickUpdate(senior, { kind: "tax", id: taxJobId }, { note: "Computation drafted", hours: "2" })).toEqual({
      ok: true,
      message: "Saved: hours logged, note added, checked in.",
    });
    expect(await db.taxJobCheckIn.count({ where: { taxJobId, staffId: senior.id } })).toBe(1);
    expect(await db.timesheetEntry.count({ where: { staffId: senior.id, taxJobId } })).toBe(1);
    expect(await db.internalNote.count({ where: { clientId, jobId: null, body: "[Form C 2026] Computation drafted" } })).toBe(1);
  });

  it("needs a note or hours, and rejects bad hours without saving the note", async () => {
    expect(await quickUpdate(senior, { kind: "tax", id: taxJobId }, { note: "  ", hours: "" })).toMatchObject({
      ok: false,
      fieldErrors: { note: ["Write a note or enter the hours you spent."] },
    });
    const before = await db.internalNote.count({ where: { clientId } });
    expect(await quickUpdate(senior, { kind: "tax", id: taxJobId }, { note: "Should not be saved", hours: "30" })).toMatchObject({
      ok: false,
      fieldErrors: { hours: [expect.any(String)] },
    });
    expect(await db.internalNote.count({ where: { clientId } })).toBe(before);
  });

  it("refuses people who are not on the client, and locked jobs, saving nothing", async () => {
    expect(await quickUpdate(outsider, { kind: "audit", id: auditJobId }, { note: "Hello", hours: "1" })).toMatchObject({
      ok: false,
      fieldErrors: { hours: ["You can only log Work or Overtime to jobs you are assigned to."] },
    });
    expect(await db.internalNote.count({ where: { authorId: outsider.id } })).toBe(0);
    expect(await db.jobCheckIn.count({ where: { staffId: outsider.id } })).toBe(0);

    await db.taxJob.update({ where: { id: taxJobId }, data: { timesheetLock: "REVIEWED" } });
    const result = await quickUpdate(senior, { kind: "tax", id: taxJobId }, { note: "Late", hours: "1" });
    expect(result.ok).toBe(false);
    expect(await db.internalNote.count({ where: { clientId, body: "[Form C 2026] Late" } })).toBe(0);
  });

  it("lets a manager or partner on the client update, and finds no job", async () => {
    expect(await quickUpdate(manager, { kind: "audit", id: auditJobId }, { note: "Manager look", hours: "" })).toMatchObject({ ok: true });
    expect(await quickUpdate(partner, { kind: "audit", id: "missing" }, { note: "x", hours: "" })).toEqual({ ok: false, error: "Job not found." });
  });
});
