import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { recordWork } from "@/lib/checkin/auto";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { raiseTaxQuietAlerts } from "@/lib/notifications/tax-quiet";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, senior: Person, admin: Person;
let clientId: string, jobId: string;
const DAY = 86_400_000;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({ data: { staffId: `K-${id}`, name, email: `k-${id}@example.com`, role, passwordHash: "x" } });
  return { id: member.id, role };
}
const count = (kind: "NO_UPDATE_STAFF" | "NO_UPDATE_MANAGER", open = false) =>
  db.notification.count({ where: { taxJobId: jobId, kind, ...(open ? { closedAt: null } : {}) } });

beforeAll(async () => {
  manager = await staff("MANAGER", "Quiet Manager");
  partner = await staff("PARTNER", "Quiet Partner");
  senior = await staff("SENIOR_1", "Quiet Senior");
  admin = await staff("ADMIN", "Quiet Admin");
  const client = await db.client.create({
    data: {
      name: `Quiet Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12,
      ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["TAX"],
    },
  });
  clientId = client.id;
  // 30 days on from today in Malaysia, whatever the hour.
  const soon = new Date(Date.parse(`${todayInMyt()}T00:00:00Z`) + 30 * DAY);
  jobId = (
    await db.taxJob.create({
      data: {
        clientId, form: "FORM_C", periodEnd: new Date("2026-06-30"), stage: "PREPARING",
        dueDate: soon, calculatedDueDate: soon, createdById: manager.id,
        createdAt: new Date(Date.now() - 20 * DAY),
      },
    })
  ).id;
});

describe("quiet tax jobs (database)", () => {
  it("warns the person in charge once, then the Manager a week later, once", async () => {
    expect(await raiseTaxQuietAlerts()).toBe(1);
    expect(await count("NO_UPDATE_STAFF")).toBe(1);
    const warning = await db.notification.findFirstOrThrow({ where: { taxJobId: jobId, kind: "NO_UPDATE_STAFF" } });
    expect(warning).toMatchObject({ recipientId: senior.id });
    expect(warning.message).toMatch(/^Form C has had no activity for 20 days and is due in 30 days\.$/);

    // The same day, or the next day: no repeat.
    expect(await raiseTaxQuietAlerts()).toBe(0);
    expect(await raiseTaxQuietAlerts(new Date(Date.now() + 3 * DAY))).toBe(0);
    expect(await count("NO_UPDATE_MANAGER")).toBe(0);

    // A week after the first warning, the Manager is told, once.
    await db.notification.updateMany({ where: { taxJobId: jobId }, data: { createdAt: new Date(Date.now() - 8 * DAY) } });
    expect(await raiseTaxQuietAlerts()).toBe(1);
    expect(await count("NO_UPDATE_MANAGER")).toBe(1);
    expect(await raiseTaxQuietAlerts()).toBe(0);
  });

  it("clears the warnings when someone works on the job, which also checks them in", async () => {
    expect(await count("NO_UPDATE_STAFF", true)).toBe(1);
    await db.$transaction((tx) => recordWork(tx, senior, { taxJobId: jobId }));
    expect(await count("NO_UPDATE_STAFF", true)).toBe(0);
    expect(await count("NO_UPDATE_MANAGER", true)).toBe(0);
    expect(await db.taxJobCheckIn.count({ where: { taxJobId: jobId, staffId: senior.id } })).toBe(1);
    // Twice in one day is still one check-in, and nothing is raised now it is active.
    await db.$transaction((tx) => recordWork(tx, senior, { taxJobId: jobId }));
    expect(await db.taxJobCheckIn.count({ where: { taxJobId: jobId } })).toBe(1);
    expect(await raiseTaxQuietAlerts()).toBe(0);
  });

  it("does not record people whose role does not check in, and skips jobs waiting on the client", async () => {
    await db.$transaction((tx) => recordWork(tx, admin, { taxJobId: jobId }));
    expect(await db.taxJobCheckIn.count({ where: { staffId: admin.id } })).toBe(0);
    await db.taxJob.update({ where: { id: jobId }, data: { stage: "CLIENT_OK", createdAt: new Date(Date.now() - 90 * DAY) } });
    await db.taxJobCheckIn.deleteMany({ where: { taxJobId: jobId } });
    expect(await raiseTaxQuietAlerts()).toBe(0);
  });
});
