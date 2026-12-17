import { describe, expect, it } from "vitest";
import { auditScope, visibleChanges } from "@/lib/audit-visibility";

const junior = { id: "j", role: "JUNIOR_1" as const };
const manager = { id: "m", role: "MANAGER" as const };

describe("audit log visibility", () => {
  it("gives Managers everything and leaves others' time and log-ins out for staff", () => {
    expect(auditScope(manager)).toEqual({});
    expect(auditScope(junior).OR?.[1]).toEqual({ actorId: "j" });
    expect(auditScope(junior).OR?.[0].action?.notIn).toContain("TIMESHEET_ENTRY_ADDED");
  });

  it("hides money from those who may not see it", () => {
    const changes = { hourlyRate: { from: "1", to: "2" }, budgetCost: 5, name: "x" };
    expect(visibleChanges(junior, changes, junior)).toEqual({ name: "x" });
    expect(visibleChanges(manager, changes, junior)).toEqual(changes);
    expect(visibleChanges(manager, changes, { id: "other", role: "PARTNER" })).toEqual({ budgetCost: 5, name: "x" });
  });
});
