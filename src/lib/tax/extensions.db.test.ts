import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { removeTaxExtension, saveTaxExtension } from "@/lib/tax/extensions";

const tag = () => randomUUID().slice(0, 8);
let master: { id: string; role: Role }, manager: { id: string; role: Role };
const iso = (date: Date | null) => date?.toISOString().slice(0, 10);

async function staff(role: Role) {
  const id = tag();
  return db.staff.create({ data: { staffId: `X-${id}`, name: `Ext ${id}`, email: `x-${id}@example.com`, role, passwordHash: "x" }, select: { id: true, role: true } });
}
beforeAll(async () => {
  master = await staff("MASTER_ADMIN");
  manager = await staff("MANAGER");
});

describe("government extensions (database)", () => {
  it("moves open jobs due that day, leaves finished ones, and can be undone", async () => {
    const job = async (stage: "PREPARING" | "DONE") => {
      const client = await db.client.create({
        data: { name: `Ext Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, services: ["TAX"] },
      });
      const due = new Date("2041-07-31");
      return db.taxJob.create({ data: { clientId: client.id, form: "FORM_C", periodEnd: new Date("2040-12-31"), stage, dueDate: due, calculatedDueDate: due, createdById: manager.id } });
    };
    const open = await job("PREPARING");
    const done = await job("DONE");
    const input = { form: "FORM_C", originalDue: "2041-07-31", newDue: "2041-08-31", reason: "LHDN announcement" };

    expect(await saveTaxExtension(manager, input)).toMatchObject({ ok: false });
    expect(await saveTaxExtension(master, { ...input, newDue: "2041-07-01" })).toMatchObject({ ok: false });
    expect(await saveTaxExtension(master, input)).toMatchObject({ ok: true });
    const read = (id: string) => db.taxJob.findUniqueOrThrow({ where: { id } });
    expect(iso((await read(open.id)).dueDate)).toBe("2041-08-31");
    expect(iso((await read(done.id)).dueDate)).toBe("2041-07-31");

    const row = await db.taxExtension.findFirstOrThrow({ where: { originalDue: new Date("2041-07-31") } });
    expect(await removeTaxExtension(manager, row.id)).toMatchObject({ ok: false });
    expect(await removeTaxExtension(master, row.id)).toMatchObject({ ok: true });
    expect(iso((await read(open.id)).dueDate)).toBe("2041-07-31");
  });
});
