import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import {
  canAssignTeam,
  canChangeOwner,
  canChangePaymentStatus,
  canCreateClient,
  canEditClient,
  canViewClient,
  clientListFilter,
  ownClientsFilter,
} from "@/lib/clients/permissions";

const as = (role: Role, id = "me") => ({ id, role });
const client = { ownerId: "owner", managerId: "mgr", partnerId: "ptr", seniorId: "snr", assignedStaffIds: ["jnr"] };

describe("client permissions", () => {
  it("lets intake roles add clients", () => {
    for (const role of ["AUDIT_ADMIN_ASSISTANT", "AUDIT_ADMIN_MANAGER", "ADMIN", "MASTER_ADMIN"] as Role[]) {
      expect(canCreateClient(as(role))).toBe(true);
    }
    for (const role of ["JUNIOR_1", "SENIOR_1", "MANAGER", "PARTNER", "SECRETARIAL"] as Role[]) {
      expect(canCreateClient(as(role))).toBe(false);
    }
  });

  it("lets intake roles and the client's own Manager and Partner edit", () => {
    expect(canEditClient(as("AUDIT_ADMIN_ASSISTANT"), client)).toBe(true);
    expect(canEditClient(as("MANAGER", "mgr"), client)).toBe(true);
    expect(canEditClient(as("PARTNER", "ptr"), client)).toBe(true);
    expect(canEditClient(as("MANAGER", "other"), client)).toBe(false);
    expect(canEditClient(as("PARTNER", "other"), client)).toBe(false);
    expect(canEditClient(as("JUNIOR_1", "mgr"), { ...client, managerId: "x" })).toBe(false);
  });

  it("limits Managers to their own clients and those with no Manager yet", () => {
    expect(canViewClient(as("MANAGER", "mgr"), client)).toBe(true);
    expect(canViewClient(as("MANAGER", "owner"), client)).toBe(true);
    expect(canViewClient(as("MANAGER", "other"), client)).toBe(false);
    expect(canViewClient(as("MANAGER", "other"), { ...client, managerId: null })).toBe(true);
    expect(clientListFilter(as("MANAGER", "mgr"))).toEqual({
      OR: [{ managerId: "mgr" }, { ownerId: "mgr" }, { managerId: null }],
    });
    expect(ownClientsFilter(as("MANAGER", "mgr"))).toEqual({ OR: [{ managerId: "mgr" }, { ownerId: "mgr" }] });
  });

  it("lets Managers, Partners and Admin assign a team, but only on clients they can see", () => {
    const open = { ...client, managerId: null };
    for (const role of ["ASSISTANT_MANAGER", "MANAGER", "SENIOR_MANAGER"] as Role[]) {
      expect(canAssignTeam(as(role, "other"), open)).toBe(true);
      expect(canAssignTeam(as(role, "other"), client)).toBe(false);
    }
    for (const role of ["PARTNER", "ADMIN", "AUDIT_ADMIN_MANAGER", "MASTER_ADMIN"] as Role[]) {
      expect(canAssignTeam(as(role, "other"), client)).toBe(true);
    }
    for (const role of ["JUNIOR_1", "SENIOR_1", "SECRETARIAL", "AUDIT_ADMIN_ASSISTANT"] as Role[]) {
      expect(canAssignTeam(as(role, "other"), open)).toBe(role === "AUDIT_ADMIN_ASSISTANT");
    }
  });

  it("lets Partners, Secretarial and intake roles see all clients", () => {
    for (const role of ["PARTNER", "SECRETARIAL", "SECRETARIAL_ASSISTANT", "ADMIN"] as Role[]) {
      expect(canViewClient(as(role, "other"), client)).toBe(true);
      expect(clientListFilter(as(role))).toEqual({});
    }
  });

  it("shows Juniors and Seniors only clients they are assigned to", () => {
    expect(canViewClient(as("SENIOR_1", "snr"), client)).toBe(true);
    expect(canViewClient(as("JUNIOR_1", "jnr"), client)).toBe(true);
    expect(canViewClient(as("JUNIOR_1", "other"), client)).toBe(false);
    expect(canViewClient(as("SENIOR_1", "other"), client)).toBe(false);
    expect(clientListFilter(as("JUNIOR_1", "jnr"))).toEqual({
      OR: [{ seniorId: "jnr" }, { assignedStaff: { some: { staffId: "jnr" } } }],
    });
    expect(clientListFilter(as("SENIOR_1", "snr"), { mine: false })).toEqual(clientListFilter(as("SENIOR_1", "snr")));
  });

  it("narrows Partners to their own clients only when asked", () => {
    expect(clientListFilter(as("PARTNER", "ptr"))).toEqual({});
    expect(clientListFilter(as("PARTNER", "ptr"), { mine: true })).toEqual({
      OR: [{ partnerId: "ptr" }, { ownerId: "ptr" }],
    });
    expect(clientListFilter(as("ADMIN"), { mine: true })).toEqual({});
  });

  it("keeps owner and payment status changes to Admin and Master Admin", () => {
    expect(canChangeOwner(as("ADMIN"))).toBe(true);
    expect(canChangeOwner(as("AUDIT_ADMIN_MANAGER"))).toBe(false);
    expect(canChangePaymentStatus(as("MASTER_ADMIN"))).toBe(true);
    expect(canChangePaymentStatus(as("PARTNER"))).toBe(false);
  });
});
