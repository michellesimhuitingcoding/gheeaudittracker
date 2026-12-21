import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { navItemsFor, planningTabsFor } from "@/lib/navigation";

const keys = (role: Role) => navItemsFor({ id: "s1", role }).map((item) => item.key);

describe("navItemsFor", () => {
  it("gives everyone home and the audit log, and only the Master Admin a password page, with no separate Notifications or Dashboard", () => {
    for (const role of ["JUNIOR_1", "MANAGER", "SECRETARIAL", "MASTER_ADMIN"] as Role[]) {
      expect(keys(role)).toEqual(expect.arrayContaining(["home", "audit"]));
      expect(keys(role).includes("password")).toBe(role === "MASTER_ADMIN");
      expect(keys(role)).not.toContain("notifications");
      expect(keys(role)).not.toContain("dashboard");
    }
  });

  it("gives the Job Planning tab to the Manager grades, the Master Admin and Partners (read-only), with billing for Managers and the Master Admin", () => {
    for (const role of ["ASSISTANT_MANAGER", "MANAGER", "SENIOR_MANAGER", "MASTER_ADMIN"] as Role[]) {
      expect(keys(role)).toEqual(expect.arrayContaining(["planning", "billing"]));
      expect(planningTabsFor(role).map((t) => t.key)).toEqual(["planning", "allocation", "capacity"]);
    }
    expect(planningTabsFor("PARTNER").map((t) => t.key)).toEqual(["planning", "allocation", "capacity"]);
    for (const role of ["ADMIN", "SENIOR_1", "AUDIT_ADMINISTRATIVE"] as Role[]) {
      expect(planningTabsFor(role).map((t) => t.key)).not.toContain("planning");
    }
    for (const role of ["SENIOR_1", "AUDIT_ADMINISTRATIVE", "SECRETARIAL"] as Role[]) {
      expect(keys(role)).not.toContain("billing");
    }
  });

  it("has no Leave page (leave is tracked outside Ghee Space)", () => {
    for (const role of ["JUNIOR_1", "MANAGER", "ADMIN", "MASTER_ADMIN"] as Role[]) {
      expect(navItemsFor({ id: "s1", role }).map((item) => item.href)).not.toContain("/leave");
    }
  });

  it("shows the Timesheet to people who keep one or may read others', not to Secretarial", () => {
    for (const role of ["JUNIOR_1", "SENIOR_1", "MANAGER", "PARTNER", "AUDIT_ADMINISTRATIVE", "MASTER_ADMIN"] as Role[]) {
      expect(keys(role)).toContain("timesheet");
    }
    for (const role of ["SECRETARIAL", "AUDIT_ADMIN_ASSISTANT", "ADMIN"] as Role[]) {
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
  it("labels the sidebar item Job Planning", () => {
    expect(navItemsFor({ id: "s1", role: "MANAGER" }).find((i) => i.key === "planning")?.label).toBe("Job Planning");
  });

  it("shows one Job Planning item to everyone who handles jobs, and not to Secretarial", () => {
    for (const role of ["JUNIOR_1", "SENIOR_2", "AUDIT_ADMINISTRATIVE", "MANAGER", "PARTNER", "ADMIN", "MASTER_ADMIN"] as Role[]) {
      expect(keys(role)).toContain("planning");
    }
    expect(keys("SECRETARIAL")).not.toContain("planning");
  });

  it("groups the links under Clients, Work, Monitor and Admin, with Home first", () => {
    const items = navItemsFor({ id: "s1", role: "MANAGER" });
    expect(items[0]).toMatchObject({ key: "home", group: undefined });
    const order = items.map((item) => item.group).filter((group, index, all) => group !== all[index - 1]);
    expect(order).toEqual(["clients", "work", "monitor", "admin"]);
    expect(items.find((item) => item.key === "audit")?.group).toBe("admin");
    expect(items.find((item) => item.key === "timesheet")?.group).toBe("work");
  });
});
