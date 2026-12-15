import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { canUseTimesheet, TIMESHEET_ROLES, timesheetCategories } from "@/lib/timesheet/permissions";

describe("timesheet permissions", () => {
  it("lets Junior, Senior and Manager log every category", () => {
    for (const role of ["JUNIOR_1", "SENIOR_1", "MANAGER"] as Role[]) {
      expect(timesheetCategories(role)).toEqual(["WORK", "OT", "AI_INTERNAL", "TRAINING_CPD"]);
    }
  });

  it("lets Partners log overtime only", () => {
    expect(timesheetCategories("PARTNER")).toEqual(["OT"]);
  });

  it("gives Admin, Audit Admin and Secretarial roles no timesheet", () => {
    for (const role of [
      "ADMIN",
      "AUDIT_ADMIN_ASSISTANT",
      "AUDIT_ADMIN_MANAGER",
      "SECRETARIAL",
      "SECRETARIAL_ASSISTANT",
      "MASTER_ADMIN",
    ] as Role[]) {
      expect(canUseTimesheet(role)).toBe(false);
    }
  });

  it("lists exactly the roles that keep a timesheet", () => {
    expect([...TIMESHEET_ROLES].sort()).toEqual(
      ["ASSISTANT_MANAGER", "AUDIT_ADMINISTRATIVE", "JUNIOR_1", "JUNIOR_2", "MANAGER", "PARTNER", "SENIOR_1", "SENIOR_2", "SENIOR_MANAGER"],
    );
    for (const role of TIMESHEET_ROLES) expect(canUseTimesheet(role)).toBe(true);
  });
});
