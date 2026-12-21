import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { managerDashboard } from "@/lib/dashboard/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
const d = (s: string) => new Date(`${s}T00:00:00Z`);
let manager: Person;

beforeAll(async () => {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `DF-${id}`, name: "DF Manager", email: `df-${id}@example.com`, role: "MANAGER", passwordHash: "x" } });
  manager = { id: row.id, role: "MANAGER" };
});

async function company(periods: string[]) {
  const client = await db.client.create({ data: { name: `DF Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, services: ["AUDIT"] } });
  for (const endsOn of periods) await db.financialPeriod.create({ data: { clientId: client.id, endsOn: d(endsOn), basis: "RECORDED" } });
  return client;
}
const formC = async (clientName: string, now: Date) => {
  const dash = await managerDashboard(manager, now);
  return [...dash.overdue, ...dash.dueSoon].filter((row) => row.kind === "FORM_C" && row.label.includes(clientName));
};

describe("dashboard upcoming Form C (database)", () => {
  it("follows each financial period's own year end, with no date made up from the current year end", async () => {
    const client = await company(["2026-06-30", "2026-12-31"]);
    const rows = await formC(client.name, new Date("2027-01-28T04:00:00Z"));
    expect(rows.map((row) => row.label)).toEqual([`Form C · ${client.name} · year end 30/06/2026`]);
    expect(rows[0].date.toISOString().slice(0, 10)).toBe("2027-01-31");
  });

  it("uses an existing Form C job's own due date, and drops it once it is filed", async () => {
    const client = await company(["2026-06-30"]);
    const job = await db.taxJob.create({ data: { clientId: client.id, form: "FORM_C", periodEnd: d("2026-06-30"), dueDate: d("2027-02-10"), createdById: manager.id } });
    const now = new Date("2027-02-05T04:00:00Z");
    const rows = await formC(client.name, now);
    expect(rows.map((row) => row.date.toISOString().slice(0, 10))).toEqual(["2027-02-10"]);
    await db.taxJob.update({ where: { id: job.id }, data: { stage: "DONE" } });
    expect(await formC(client.name, now)).toEqual([]);
  });
});
