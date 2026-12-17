import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { canUseTimesheet, TIMESHEET_ROLES, timesheetCategories } from "@/lib/timesheet/permissions";

describe("timesheet permissions", () => {
  it("lets Junior, Senior and Manager log every category", () => {
    for (const role of ["JUNIOR_1", "SENIOR_1", "MANAGER"] as Role[]) {
      expect(timesheetCategories(role)).toEqual(["WORK", "OT", "STOCK_COUNT", "CASH_COUNT", "PPE_SIGHTING", "INTERNAL_AI_OPS", "TRAINING_CPD"]);
    }
  });

  it("lets Partners, Admin and Audit Admin log every category too", () => {
    for (const role of ["PARTNER", "ADMIN", "AUDIT_ADMIN_ASSISTANT", "AUDIT_ADMIN_MANAGER"] as Role[]) {
      expect(timesheetCategories(role)).toHaveLength(7);
    }
  });

  it("gives the Secretarial roles and Master Admin no timesheet", () => {
    for (const role of [
      "SECRETARIAL",
      "SECRETARIAL_ASSISTANT",
      "MASTER_ADMIN",
    ] as Role[]) {
      expect(canUseTimesheet(role)).toBe(false);
    }
  });

  it("lists exactly the roles that keep a timesheet", () => {
    expect([...TIMESHEET_ROLES].sort()).toEqual(
      [
        "ADMIN",
        "ASSISTANT_MANAGER",
        "AUDIT_ADMINISTRATIVE",
        "AUDIT_ADMIN_ASSISTANT",
        "AUDIT_ADMIN_MANAGER",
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
