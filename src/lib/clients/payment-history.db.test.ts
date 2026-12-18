import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { paymentHistory } from "./payment-history";

describe("payment status history (database)", () => {
  it("lists payment changes newest first and skips other edits", async () => {
    const tag = randomUUID().slice(0, 6);
    const admin = await db.staff.create({ data: { staffId: `PH-${tag}`, name: `PH Admin ${tag}`, email: `ph-${tag}@example.com`, role: "ADMIN", passwordHash: "x" } });
    const client = await db.client.create({ data: { name: `PH Co ${tag}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, services: ["AUDIT"], ownerId: admin.id } });
    const write = (changes: Record<string, unknown>) => recordAudit(db, { action: "CLIENT_UPDATED", actorId: admin.id, entityType: "Client", entityId: client.id, changes });
    await write({ paymentStatus: { from: "Not invoiced", to: "Unpaid" } });
    await write({ name: { from: "A", to: "B" } });
    await write({ paymentStatus: { from: "Unpaid", to: "Paid" } });

    const history = await paymentHistory(client.id);
    expect(history.map((row) => `${row.from}>${row.to}`)).toEqual(["Unpaid>Paid", "Not invoiced>Unpaid"]);
    expect(history[0].by).toBe(admin.name);
  });
});
