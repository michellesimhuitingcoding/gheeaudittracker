import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { deadlineLevel } from "@/lib/notifications/rules";
import { raiseDeadlineReminders } from "@/lib/notifications/deadlines";
import { DEFAULT_SETTINGS } from "@/lib/settings/schema";
import { getSettings, saveSettings } from "@/lib/settings/service";

const tag = () => randomUUID().slice(0, 8);

async function staff(role: Role, name: string) {
  const id = tag();
  return db.staff.create({ data: { staffId: id, name, email: `${id}@ghee.test`, role, passwordHash: "x" } });
}

// The form sends numbers as text and ticks as true or false.
const form = (changes: Record<string, unknown> = {}) =>
  Object.fromEntries(Object.entries({ ...DEFAULT_SETTINGS, ...changes }).map(([key, value]) => [key, typeof value === "number" ? String(value) : value]));

afterAll(() => db.firmSettings.deleteMany());

describe("settings (database)", () => {
  it("starts with the built-in values and only the Master Admin changes them", async () => {
    await db.firmSettings.deleteMany();
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
    const master = await staff("MASTER_ADMIN", "Set Master");
    for (const role of ["ADMIN", "PARTNER", "MANAGER"] as const) {
      expect(await saveSettings(await staff(role, "Set Other"), form({ popups: false }))).toMatchObject({ ok: false });
    }
    expect(await saveSettings(master, form({ deadlineFirstDays: 1 }))).toMatchObject({ ok: false, fieldErrors: { deadlineFirstDays: expect.any(Array) } });
    expect(await saveSettings(master, form({ noUpdatePartnerDays: 3 }))).toMatchObject({ ok: false });
    expect(await saveSettings(master, form({ quietDays: "-1" }))).toMatchObject({ ok: false });
    expect(await saveSettings(master, form({ deadlineFirstDays: 14, overdueEveryDays: 3, popups: false }))).toMatchObject({ ok: true });
    expect(await getSettings()).toMatchObject({ deadlineFirstDays: 14, overdueEveryDays: 3, popups: false, despatchDays: 30 });
    expect(await db.auditLog.count({ where: { action: "SETTINGS_CHANGED", actorId: master.id } })).toBe(1);
  });

  it("uses the chosen days, repeats overdue reminders and copies the Partner when asked", async () => {
    const rules = { ...DEFAULT_SETTINGS, deadlineFirstDays: 14, overdueEveryDays: 3, overdueCopyPartner: true };
    expect([15, 14, 1, -1].map((left) => deadlineLevel(left, rules))).toEqual([null, "DEADLINE_WEEK", "DEADLINE_DAY", "DEADLINE_OVERDUE"]);
    expect(deadlineLevel(-1, { ...rules, overdueNotice: false })).toBeNull();
    expect(deadlineLevel(5, { ...rules, deadlineFirstDays: 0 })).toBeNull();

    const partner = await staff("PARTNER", "Set Partner");
    const senior = await staff("SENIOR_1", "Set Senior");
    const client = await db.client.create({
      data: { name: `Set Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: partner.id, partnerId: partner.id, seniorId: senior.id, services: ["TAX"] },
    });
    const job = await db.taxJob.create({ data: { clientId: client.id, form: "FORM_C", periodEnd: new Date("2025-12-31"), dueDate: new Date("2026-01-31"), createdById: partner.id } });
    const sent = () => db.notification.count({ where: { taxJobId: job.id, recipientId: partner.id } });
    // Sent rows carry today's real date, so later runs are counted from it.
    const later = (days: number) => new Date(Date.now() + days * 86_400_000);
    await raiseDeadlineReminders(later(0), rules);
    expect(await sent()).toBe(1);
    await raiseDeadlineReminders(later(1), rules);
    expect(await sent()).toBe(1);
    await raiseDeadlineReminders(later(4), rules);
    expect(await sent()).toBe(2);
  });
});
