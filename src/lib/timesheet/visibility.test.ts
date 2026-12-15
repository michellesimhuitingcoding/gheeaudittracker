import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { canViewOthersTimesheets, canViewTimesheetOf } from "@/lib/timesheet/visibility";

const as = (role: Role, id = "me") => ({ id, role });
const sees = (viewer: Role, subject: Role) => canViewTimesheetOf(as(viewer, "v"), as(subject, "s"));

describe("who may read whose timesheet", () => {
  it("always lets people read their own", () => {
    for (const role of ["JUNIOR_1", "ADMIN", "AUDIT_ADMIN_ASSISTANT", "SECRETARIAL"] as Role[]) {
      expect(canViewTimesheetOf(as(role, "x"), as(role, "x"))).toBe(true);
    }
  });

  it("keeps Juniors, Admin and Audit Admin Assistant to their own", () => {
    for (const viewer of ["JUNIOR_1", "JUNIOR_2", "ADMIN", "AUDIT_ADMIN_ASSISTANT", "AUDIT_ADMIN_MANAGER"] as Role[]) {
      for (const subject of ["JUNIOR_1", "SENIOR_1", "MANAGER", "PARTNER"] as Role[]) {
        expect(sees(viewer, subject)).toBe(false);
      }
      expect(canViewOthersTimesheets(viewer)).toBe(false);
    }
  });

  it("lets Seniors read Juniors and Seniors only", () => {
    for (const viewer of ["SENIOR_1", "SENIOR_2"] as Role[]) {
      for (const subject of ["JUNIOR_1", "JUNIOR_2", "SENIOR_1", "SENIOR_2"] as Role[]) expect(sees(viewer, subject)).toBe(true);
      for (const subject of ["AUDIT_ADMINISTRATIVE", "MANAGER", "PARTNER", "ADMIN"] as Role[]) expect(sees(viewer, subject)).toBe(false);
    }
  });

  it("lets Managers read Juniors, Seniors and Audit Administrative staff", () => {
    for (const viewer of ["ASSISTANT_MANAGER", "MANAGER", "SENIOR_MANAGER"] as Role[]) {
      for (const subject of ["JUNIOR_2", "SENIOR_1", "AUDIT_ADMINISTRATIVE"] as Role[]) expect(sees(viewer, subject)).toBe(true);
      for (const subject of ["MANAGER", "PARTNER", "ADMIN"] as Role[]) expect(sees(viewer, subject)).toBe(false);
    }
  });

  it("lets Partner, Audit Administrative and Master Admin read everyone", () => {
    for (const viewer of ["PARTNER", "AUDIT_ADMINISTRATIVE", "MASTER_ADMIN"] as Role[]) {
      for (const subject of ["JUNIOR_1", "SENIOR_2", "MANAGER", "PARTNER", "ADMIN"] as Role[]) expect(sees(viewer, subject)).toBe(true);
      expect(canViewOthersTimesheets(viewer)).toBe(true);
    }
  });
});
