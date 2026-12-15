import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import {
  canChangeClientLeads,
  canChangeOwner,
  canChangePaymentStatus,
  canCreateClient,
  canEditClient,
  canSeeClientPrivate,
  canViewClient,
  clientListFilter,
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

  it("lets intake roles and any Partner edit, and Managers only clients they manage or sourced", () => {
    expect(canEditClient(as("AUDIT_ADMIN_ASSISTANT"), client)).toBe(true);
    expect(canEditClient(as("PARTNER", "other"), client)).toBe(true);
    for (const role of ["ASSISTANT_MANAGER", "MANAGER", "SENIOR_MANAGER"] as Role[]) {
      expect(canEditClient(as(role, "mgr"), client)).toBe(true);
      expect(canEditClient(as(role, "owner"), client)).toBe(true);
      expect(canEditClient(as(role, "other"), client)).toBe(false);
      expect(canEditClient(as(role, "other"), { ...client, managerId: null })).toBe(false);
    }
    for (const role of ["JUNIOR_1", "SENIOR_2", "AUDIT_ADMINISTRATIVE", "SECRETARIAL"] as Role[]) {
      expect(canEditClient(as(role, "mgr"), client)).toBe(false);
    }
  });

  it("lets only Admin, Master Admin, Audit Admin Manager and Partners change a client's Manager or Partner", () => {
    for (const role of ["ADMIN", "MASTER_ADMIN", "AUDIT_ADMIN_MANAGER", "PARTNER"] as Role[]) {
      expect(canChangeClientLeads(as(role))).toBe(true);
    }
    for (const role of ["MANAGER", "SENIOR_MANAGER", "AUDIT_ADMIN_ASSISTANT", "SENIOR_1"] as Role[]) {
      expect(canChangeClientLeads(as(role))).toBe(false);
    }
  });

  it("hides private details from Juniors, Seniors and Audit Administrative staff outside the client's team", () => {
    for (const role of ["JUNIOR_2", "SENIOR_1", "AUDIT_ADMINISTRATIVE"] as Role[]) {
      expect(canSeeClientPrivate(as(role, "other"), client)).toBe(false);
      expect(canSeeClientPrivate(as(role, "jnr"), client)).toBe(true);
    }
    for (const role of ["MANAGER", "PARTNER", "ADMIN", "SECRETARIAL"] as Role[]) {
      expect(canSeeClientPrivate(as(role, "other"), client)).toBe(true);
    }
  });

  it("limits Managers to their own clients", () => {
    expect(canViewClient(as("MANAGER", "mgr"), client)).toBe(true);
    expect(canViewClient(as("MANAGER", "owner"), client)).toBe(true);
    expect(canViewClient(as("MANAGER", "other"), client)).toBe(false);
    expect(clientListFilter(as("MANAGER", "mgr"))).toEqual({ OR: [{ managerId: "mgr" }, { ownerId: "mgr" }] });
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
