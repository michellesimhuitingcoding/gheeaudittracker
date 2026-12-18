import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { clientListWhere } from "@/lib/clients/list";
import { setClientRemoved } from "@/lib/clients/remove";

const staff = async (role: Role) => {
  const row = await db.staff.create({ data: { staffId: `RV-${randomUUID().slice(0, 8)}`, name: role, email: `${randomUUID()}@ghee.test`, role, passwordHash: "x" } });
  return { id: row.id, role };
};

describe("removing a company (database)", () => {
  it("lets Audit Administrative remove it after a change of auditor, and put it back", async () => {
    const admin = await staff("AUDIT_ADMINISTRATIVE");
    const manager = await staff("MANAGER");
    const client = await db.client.create({
      data: { name: `Leaving Co ${randomUUID().slice(0, 8)}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, services: ["AUDIT"] },
    });
    const listed = (state: "all" | "removed") =>
      db.client.count({ where: clientListWhere({ id: client.id }, { state }) });

    expect(await setClientRemoved(admin, client.id, true)).toMatchObject({ ok: false });
    await db.client.update({ where: { id: client.id }, data: { status: "INACTIVE" } });
    expect(await setClientRemoved(manager, client.id, true)).toMatchObject({ ok: false });
    expect(await setClientRemoved(admin, client.id, true)).toMatchObject({ ok: true });
    expect([await listed("all"), await listed("removed")]).toEqual([0, 1]);
    expect(await setClientRemoved(admin, client.id, false)).toMatchObject({ ok: true });
    expect([await listed("all"), await listed("removed")]).toEqual([1, 0]);

    const assistant = await staff("AUDIT_ADMIN_ASSISTANT");
    expect(await setClientRemoved(assistant, client.id, true)).toMatchObject({ ok: true });
    expect(await setClientRemoved(assistant, client.id, false)).toMatchObject({ ok: true });
    for (const role of ["ADMIN", "MASTER_ADMIN", "PARTNER"] as Role[]) {
      expect(await setClientRemoved(await staff(role), client.id, true)).toMatchObject({ ok: false });
    }
  });
});
