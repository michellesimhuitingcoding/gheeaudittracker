import { describe, expect, it } from "vitest";
import { canViewClient } from "@/lib/clients/permissions";
import { describeChanges } from "@/lib/format";
import { isManagerRole, isOperationalRole, ROLES } from "@/lib/roles";
import { timesheetCategories } from "@/lib/timesheet/permissions";

const client = { ownerId: "o", managerId: "me", partnerId: null, seniorId: null, assignedStaffIds: ["me"] };

describe("staff grades", () => {
  it("groups every operational and manager grade", () => {
    expect(ROLES.filter(isOperationalRole)).toEqual(["JUNIOR_1", "JUNIOR_2", "SENIOR_1", "SENIOR_2", "AUDIT_ADMINISTRATIVE", "ACCOUNT_ASSISTANT"]);
    expect(ROLES.filter(isManagerRole)).toEqual(["ASSISTANT_MANAGER", "MANAGER", "SENIOR_MANAGER"]);
  });

  it("gives each grade its group's access", () => {
    for (const role of ROLES.filter((role) => isOperationalRole(role) || isManagerRole(role))) {
      expect(canViewClient({ id: "me", role }, client)).toBe(true);
      // Audit Administrative does admin and training time only.
      if (role !== "AUDIT_ADMINISTRATIVE") expect(timesheetCategories(role)).toContain("WORK");
    }
  });

  it("labels roles in audit entries written before the grades", () => {
    expect(describeChanges({ role: { from: "JUNIOR", to: "SENIOR_2" } })).toEqual(["Role: Junior → Senior 2"]);
  });
});

describe("Account Assistant", () => {
  it("has the same access and timesheet as Junior 1", () => {
    expect(timesheetCategories("ACCOUNT_ASSISTANT")).toEqual(timesheetCategories("JUNIOR_1"));
    expect(canViewClient({ id: "me", role: "ACCOUNT_ASSISTANT" }, client)).toBe(canViewClient({ id: "me", role: "JUNIOR_1" }, client));
    expect(isOperationalRole("ACCOUNT_ASSISTANT")).toBe(true);
  });
});
