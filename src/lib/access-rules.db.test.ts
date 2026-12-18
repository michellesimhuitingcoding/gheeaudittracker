import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { checkStageMove } from "@/lib/jobs/stages";
import { addTimesheetEntry } from "@/lib/timesheet/service";

describe("fixes", () => {
  it("needs a note, a ticked count and an assignment", async () => {
    const people = { managerId: "m", partnerId: "p", signingPartnerIds: [], seniorId: "s", assignedStaffIds: [] as string[] };
    const aa = { id: "aa", role: "AUDIT_ADMINISTRATIVE" as Role };
    expect(checkStageMove(aa, null, people).ok).toBe(true);
    expect(checkStageMove(aa, "IN_PROGRESS", people).ok).toBe(false);
    expect(checkStageMove(aa, "IN_PROGRESS", { ...people, assignedStaffIds: ["aa"] }).ok).toBe(true);

    const id = randomUUID().slice(0, 8);
    const s = await db.staff.create({ data: { staffId: `F-${id}`, name: "F", email: `f-${id}@example.com`, role: "SENIOR_1", passwordHash: "x" } });
    const c = await db.client.create({ data: { name: `Fix ${id}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: s.id, seniorId: s.id, services: ["AUDIT"] } });
    const job = await db.auditJob.create({ data: { clientId: c.id, year: 2025, createdById: s.id } });
    const base = { date: todayInMyt(), jobId: job.id, hours: 1 };
    expect(await addTimesheetEntry(s, { ...base, category: "WORK" })).toMatchObject({ ok: false });
    expect(await addTimesheetEntry(s, { ...base, category: "STOCK_COUNT" })).toMatchObject({ ok: false });
    await db.auditJob.update({ where: { id: job.id }, data: { needsStockCount: true } });
    expect(await addTimesheetEntry(s, { ...base, category: "STOCK_COUNT" })).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(s, { ...base, category: "WORK", note: "n" })).toMatchObject({ ok: true });
  });
});
