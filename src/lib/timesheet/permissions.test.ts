import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { canUseTimesheet, TIMESHEET_ROLES, timesheetCategories } from "@/lib/timesheet/permissions";

describe("timesheet permissions", () => {
  it("lets Junior, Senior and Manager log every category", () => {
    for (const role of ["JUNIOR_1", "SENIOR_1", "MANAGER"] as Role[]) {
      expect(timesheetCategories(role)).toEqual(["WORK", "OT", "STOCK_COUNT", "CASH_COUNT", "PPE_SIGHTING", "INTERNAL_AI_OPS", "TRAINING_CPD"]);
    }
  });

  it("lets Partners log every category too", () => {
    expect(timesheetCategories("PARTNER")).toHaveLength(7);
  });

  it("limits Audit Administrative to Accounting, Admin and Training, and nobody else gets Accounting", () => {
    expect(timesheetCategories("AUDIT_ADMINISTRATIVE")).toEqual(["ACCOUNTING", "INTERNAL_AI_OPS", "TRAINING_CPD"]);
    for (const role of ["JUNIOR_1", "SENIOR_2", "MANAGER", "PARTNER"] as Role[]) {
      expect(timesheetCategories(role)).not.toContain("ACCOUNTING");
    }
  });

  it("gives Admin, the Secretarial roles, the Audit Admin Assistant and Master Admin no timesheet", () => {
    for (const role of [
      "ADMIN",
      "SECRETARIAL",
      "SECRETARIAL_ASSISTANT",
      "AUDIT_ADMIN_ASSISTANT",
      "MASTER_ADMIN",
    ] as Role[]) {
      expect(canUseTimesheet(role)).toBe(false);
    }
  });

  it("lists exactly the roles that keep a timesheet", () => {
    expect([...TIMESHEET_ROLES].sort()).toEqual(
      [
        "ASSISTANT_MANAGER",
        "AUDIT_ADMINISTRATIVE",
        "JUNIOR_1",
        "JUNIOR_2",
        "MANAGER",
        "PARTNER",
        "SENIOR_1",
        "SENIOR_2",
        "SENIOR_MANAGER",
      ],
    );
    for (const role of TIMESHEET_ROLES) expect(canUseTimesheet(role)).toBe(true);
  });
});
