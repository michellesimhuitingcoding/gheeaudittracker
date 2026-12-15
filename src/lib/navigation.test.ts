import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { navItemsFor } from "@/lib/navigation";

const keys = (role: Role) => navItemsFor({ id: "s1", role }).map((item) => item.key);

describe("navItemsFor", () => {
  it("gives everyone home, notifications and change password", () => {
    for (const role of ["JUNIOR_1", "MANAGER", "SECRETARIAL", "MASTER_ADMIN"] as Role[]) {
      expect(keys(role)).toEqual(expect.arrayContaining(["home", "notifications", "password"]));
    }
  });

  it("has no Leave page (leave is tracked outside GHEE SPACE)", () => {
    for (const role of ["JUNIOR_1", "MANAGER", "ADMIN", "MASTER_ADMIN"] as Role[]) {
      expect(navItemsFor({ id: "s1", role }).map((item) => item.href)).not.toContain("/leave");
    }
  });

  it("shows the dashboards to Managers and Partners only", () => {
    for (const role of ["MANAGER", "SENIOR_MANAGER", "PARTNER"] as Role[]) {
      expect(keys(role)).toEqual(expect.arrayContaining(["dashboard", "progress", "team"]));
    }
    for (const role of ["JUNIOR_1", "SENIOR_2", "AUDIT_ADMINISTRATIVE", "ADMIN"] as Role[]) {
      expect(keys(role)).not.toContain("dashboard");
    }
  });

  it("shows the Timesheet to people who keep one or may read others', not to Admin or Secretarial", () => {
    for (const role of ["JUNIOR_1", "SENIOR_1", "MANAGER", "PARTNER", "AUDIT_ADMINISTRATIVE", "MASTER_ADMIN"] as Role[]) {
      expect(keys(role)).toContain("timesheet");
    }
    for (const role of ["ADMIN", "AUDIT_ADMIN_ASSISTANT", "SECRETARIAL"] as Role[]) {
      expect(keys(role)).not.toContain("timesheet");
    }
  });

  it("shows Auditors only to the Master Admin", () => {
    expect(keys("MASTER_ADMIN")).toContain("auditors");
    expect(keys("ADMIN")).not.toContain("auditors");
  });

  it("uses readable labels, never paths", () => {
    for (const item of navItemsFor({ id: "s1", role: "MASTER_ADMIN" })) {
      expect(item.label).not.toMatch(/\//);
    }
  });
});

describe("Workload link", () => {
  it("shows to everyone who handles jobs, and not to Secretarial", () => {
    for (const role of ["JUNIOR_1", "SENIOR_2", "AUDIT_ADMINISTRATIVE", "MANAGER", "PARTNER", "ADMIN", "MASTER_ADMIN"] as Role[]) {
      expect(keys(role)).toContain("workload");
    }
    expect(keys("SECRETARIAL")).not.toContain("workload");
  });
});
