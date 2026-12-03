import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { navItemsFor } from "@/lib/navigation";

const keys = (role: Role) => navItemsFor({ id: "s1", role }).map((item) => item.key);

describe("navItemsFor", () => {
  it("gives everyone home, leave, notifications and change password", () => {
    for (const role of ["JUNIOR", "MANAGER", "SECRETARIAL", "MASTER_ADMIN"] as Role[]) {
      expect(keys(role)).toEqual(expect.arrayContaining(["home", "leave", "notifications", "password"]));
    }
  });

  it("shows the manager pages only to Managers", () => {
    expect(keys("MANAGER")).toEqual(expect.arrayContaining(["dashboard", "progress", "team"]));
    expect(keys("PARTNER")).not.toContain("dashboard");
  });

  it("shows the Timesheet to everyone, including the Master Admin", () => {
    for (const role of ["JUNIOR", "PARTNER", "ADMIN", "SECRETARIAL", "MASTER_ADMIN"] as Role[]) {
      expect(keys(role)).toContain("timesheet");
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
