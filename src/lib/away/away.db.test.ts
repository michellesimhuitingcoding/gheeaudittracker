import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { clearStaffAway, setStaffAway } from "./service";

const tag = () => randomUUID().slice(0, 8);
let managerId: string;

async function staff(active = true) {
  const id = tag();
  const member = await db.staff.create({
    data: { staffId: `A-${id}`, name: "Away Test", email: `a-${id}@example.com`, role: "JUNIOR_1", passwordHash: "x", active },
  });
  return member.id;
}

const now = new Date("2032-03-10T01:00:00Z");
const leave = { from: "2032-03-20", to: "2032-03-24", reason: "Annual leave" };

beforeAll(async () => {
  managerId = await staff();
});

describe("away dates (database)", () => {
  it("saves and clears them, with an audit entry each time", async () => {
    const id = await staff();
    expect(await setStaffAway(managerId, id, leave, now)).toEqual({ ok: true, message: "Away dates saved." });
    expect(await setStaffAway(managerId, id, leave, now)).toEqual({ ok: true, message: "No change." });
    expect(await clearStaffAway(managerId, id)).toEqual({ ok: true, message: "Away dates cleared." });

    const entries = await db.auditLog.findMany({
      where: { entityId: id },
      orderBy: { at: "asc" },
      select: { action: true, actorId: true, changes: true },
    });
    expect(entries.map((entry) => entry.action)).toEqual(["STAFF_AWAY_SET", "STAFF_AWAY_CLEARED"]);
    expect(entries[0]).toMatchObject({
      actorId: managerId,
      changes: { unavailableFrom: { from: null, to: "2032-03-20" }, unavailableReason: { from: null, to: "Annual leave" } },
    });
    const after = await db.staff.findUniqueOrThrow({ where: { id } });
    expect([after.unavailableFrom, after.unavailableTo, after.unavailableReason]).toEqual([null, null, null]);
  });

  it("refuses bad dates and inactive staff", async () => {
    const id = await staff();
    expect(await setStaffAway(managerId, id, { ...leave, to: "2032-03-19" }, now)).toMatchObject({
      ok: false,
      fieldErrors: { to: ["The last day cannot be before the first."] },
    });
    const gone = await staff(false);
    expect(await setStaffAway(managerId, gone, leave, now)).toEqual({ ok: false, error: "This staff member is inactive." });
  });
});
