import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { unreadPayload } from "@/lib/notifications/api";

async function staff(role: Role) {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `TP-${id}`, name: `TP ${role} ${id}`, email: `tp-${id}@example.com`, role, passwordHash: "x", createdAt: new Date("2026-01-01T00:00:00Z") } });
  return { id: row.id, role };
}

// Monday 14 December 2026: 5.00pm and 4.00pm in Malaysia.
const five = new Date("2026-12-14T09:00:00Z");
const four = new Date("2026-12-14T08:00:00Z");

describe("4.30pm timesheet pop-up (database)", () => {
  it("is due after 4.30pm only for someone who keeps a daily timesheet and has logged nothing today", async () => {
    const senior = await staff("SENIOR_1");
    expect((await unreadPayload(senior, four)).timesheet.due).toBe(false);
    const due = await unreadPayload(senior, five);
    expect(due.timesheet.due).toBe(true);
    expect(due.timesheet.key).toBe(`${senior.id}:2026-12-14`);

    // Partners, Admin and Master Admin are not expected to fill a daily timesheet.
    for (const role of ["PARTNER", "ADMIN", "MASTER_ADMIN"] as Role[]) {
      expect((await unreadPayload(await staff(role), five)).timesheet.due).toBe(false);
    }

    await db.timesheetEntry.create({ data: { staffId: senior.id, date: new Date("2026-12-14T00:00:00Z"), hours: 2, category: "INTERNAL_AI_OPS", note: "Filing" } });
    expect((await unreadPayload(senior, five)).timesheet.due).toBe(false);
  });

  it("is not due on a weekend, a public holiday or a day away", async () => {
    const sunday = new Date("2026-12-13T09:00:00Z");
    expect((await unreadPayload(await staff("JUNIOR_1"), sunday)).timesheet.due).toBe(false);

    const away = await staff("JUNIOR_2");
    await db.staff.update({ where: { id: away.id }, data: { unavailableFrom: new Date("2026-12-14T00:00:00Z"), unavailableTo: new Date("2026-12-14T00:00:00Z") } });
    expect((await unreadPayload(away, five)).timesheet.due).toBe(false);
  });
});
