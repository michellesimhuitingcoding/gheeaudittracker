import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { decideOvertimeClaim, submitOvertimeClaim } from "@/lib/overtime/service";

type Person = { id: string; role: Role };
let junior: Person, manager: Person, other: Person, partner: Person;

async function staff(role: Role): Promise<Person> {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `OT-${id}`, name: `OT ${id}`, email: `ot-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}

beforeAll(async () => {
  junior = await staff("JUNIOR_1");
  manager = await staff("MANAGER");
  other = await staff("MANAGER");
  partner = await staff("PARTNER");
  await db.timesheetEntry.create({ data: { staffId: junior.id, date: new Date("2026-11-20T00:00:00Z"), hours: "2.5", category: "OT", note: "Count" } });
});

describe("overtime claim (database)", () => {
  const send = (today: string, period = "2026-11") => submitOvertimeClaim(junior, { period, managerId: manager.id }, today);
  const claim = () => db.overtimeClaim.findFirstOrThrow({ where: { staffId: junior.id } });

  it("closes after the closing day and needs overtime on the timesheet", async () => {
    expect(await send("2026-12-07")).toMatchObject({ ok: false, error: "Claims for November 2026 are closed." });
    expect(await send("2026-12-06", "2026-12")).toMatchObject({ ok: false });
    expect(await submitOvertimeClaim(manager, { period: "2026-11", managerId: other.id }, "2026-12-01")).toMatchObject({ ok: false });
  });

  it("goes from staff to the named Manager to a Partner", async () => {
    expect(await send("2026-12-06")).toMatchObject({ ok: true });
    const { id } = await claim();
    expect(await decideOvertimeClaim(other, id, "approve")).toMatchObject({ ok: false });
    expect(await decideOvertimeClaim(partner, id, "approve")).toMatchObject({ ok: false });
    expect(await decideOvertimeClaim(manager, id, "return")).toMatchObject({ ok: false });
    expect(await decideOvertimeClaim(manager, id, "return", "Check the date")).toMatchObject({ ok: true });
    // A returned claim can be sent again even after the closing day.
    expect(await send("2026-12-20")).toMatchObject({ ok: true });
    expect(await decideOvertimeClaim(manager, id, "approve")).toMatchObject({ ok: true });
    expect(await send("2026-12-05")).toMatchObject({ ok: false });
    expect(await decideOvertimeClaim(partner, id, "approve")).toMatchObject({ ok: true });
    const approved = await claim();
    expect([approved.status, Number(approved.hours), approved.signedById]).toEqual(["SIGNED", 2.5, partner.id]);
  });
});
