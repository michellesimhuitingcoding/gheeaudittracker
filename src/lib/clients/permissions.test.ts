import { onServiceTeamWhere } from "@/lib/teams/service-team";
import { describe, expect, it } from "vitest";
import { managedBy } from "@/lib/clients/manager-of";
import type { Role } from "@/generated/prisma/enums";
import {
  canChangeClientLeads,
  canChangeOwner,
  canChangePaymentStatus,
  canCreateClient,
  canEditClient,
  canViewClient,
  clientListFilter,
  secretarialClientWhere,
  secretarialSeesJob,
} from "@/lib/clients/permissions";

const as = (role: Role, id = "me") => ({ id, role });
const client = { ownerId: "owner", managerId: "mgr", partnerId: "ptr", seniorId: "snr", assignedStaffIds: ["jnr"] };

describe("client permissions", () => {
  it("lets only Audit Administrative, its assistant and Master Admin add clients", () => {
    for (const role of ["AUDIT_ADMIN_ASSISTANT", "AUDIT_ADMINISTRATIVE", "MASTER_ADMIN"] as Role[]) {
      expect(canCreateClient(as(role))).toBe(true);
    }
    for (const role of ["JUNIOR_1", "SENIOR_1", "MANAGER", "PARTNER", "SECRETARIAL", "ADMIN"] as Role[]) {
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
    for (const role of ["JUNIOR_1", "SENIOR_2", "SECRETARIAL"] as Role[]) {
      expect(canEditClient(as(role, "mgr"), client)).toBe(false);
    }
  });

  it("lets only Master Admin, Audit Administrative, its assistant and Partners change a client's Manager or Partner", () => {
    for (const role of ["MASTER_ADMIN", "AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT", "PARTNER"] as Role[]) {
      expect(canChangeClientLeads(as(role))).toBe(true);
    }
    for (const role of ["ADMIN", "MANAGER", "SENIOR_MANAGER", "SENIOR_1"] as Role[]) {
      expect(canChangeClientLeads(as(role))).toBe(false);
    }
  });

  it("lets Juniors and Seniors work only on their own clients", () => {

    expect(canViewClient(as("AUDIT_ADMINISTRATIVE", "other"), client)).toBe(true);
    for (const role of ["JUNIOR_2", "SENIOR_1"] as Role[]) {
      expect(canViewClient(as(role, "other"), client)).toBe(false);
      expect(canViewClient(as(role, "jnr"), client)).toBe(true);
    }
  });

  it("limits Managers to their own clients", () => {
    expect(canViewClient(as("MANAGER", "mgr"), client)).toBe(true);
    expect(canViewClient(as("MANAGER", "owner"), client)).toBe(true);
    expect(canViewClient(as("MANAGER", "other"), client)).toBe(false);
    // A Manager lists the companies they are primary or joint Manager of, or sourced.
    expect(clientListFilter(as("MANAGER", "mgr"))).toEqual({
      OR: [managedBy("mgr"), { ownerId: "mgr" }, onServiceTeamWhere("mgr")],
    });
    expect(canViewClient(as("MANAGER", "jnt"), { ...client, jointManagerIds: ["jnt"] })).toBe(true);
    expect(canViewClient(as("MANAGER", "jnt"), client)).toBe(false);
  });

  it("lets Partners and intake roles see all clients", () => {
    for (const role of ["PARTNER", "ADMIN"] as Role[]) {
      expect(canViewClient(as(role, "other"), client)).toBe(true);
      expect(clientListFilter(as(role))).toEqual({});
    }
  });

  it("limits Secretarial to audit jobs from final review onwards and to closure cases", () => {
    for (const role of ["SECRETARIAL", "SECRETARIAL_ASSISTANT"] as Role[]) {
      expect(canViewClient(as(role, "other"), client)).toBe(false);
      expect(clientListFilter(as(role))).toEqual(secretarialClientWhere);
    }
    expect(JSON.stringify(secretarialClientWhere)).toContain("closureCase");
    for (const stage of ["FINAL_REVIEW", "FINALISATION", "PRINTING", "BILL", "DESPATCH"] as const) {
      expect(secretarialSeesJob(stage)).toBe(true);
    }
    for (const stage of ["DOCUMENTS_RECEIVED", "PRE_AUDIT", "READY", "IN_PROGRESS", "MANAGER_REVIEW", "PARTNER_REVIEW", "CLEAR_REVIEW", null] as const) {
      expect(secretarialSeesJob(stage)).toBe(false);
    }
  });

  it("shows Juniors and Seniors only clients they are assigned to", () => {
    expect(canViewClient(as("SENIOR_1", "snr"), client)).toBe(true);
    expect(canViewClient(as("JUNIOR_1", "jnr"), client)).toBe(true);
    expect(canViewClient(as("JUNIOR_1", "other"), client)).toBe(false);
    expect(canViewClient(as("SENIOR_1", "other"), client)).toBe(false);
    expect(clientListFilter(as("JUNIOR_1", "jnr"))).toEqual({
      OR: [{ seniorId: "jnr" }, { assignedStaff: { some: { staffId: "jnr" } } }, onServiceTeamWhere("jnr")],
    });
    expect(clientListFilter(as("SENIOR_1", "snr"), { mine: false })).toEqual(clientListFilter(as("SENIOR_1", "snr")));
  });

  it("narrows Partners to their own clients only when asked", () => {
    expect(clientListFilter(as("PARTNER", "ptr"))).toEqual({});
    expect(clientListFilter(as("PARTNER", "ptr"), { mine: true })).toEqual({
      OR: [{ partnerId: "ptr" }, { ownerId: "ptr" }, onServiceTeamWhere("ptr")],
    });
    expect(clientListFilter(as("ADMIN"), { mine: true })).toEqual({});
  });

  it("lets the people who keep the client data set who sourced it, and keeps payment status to Admin and Master Admin", () => {
    for (const role of ["AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT", "MASTER_ADMIN"] as Role[]) expect(canChangeOwner(as(role))).toBe(true);
    expect(canChangeOwner(as("ADMIN"))).toBe(false);
    for (const role of ["ADMIN", "MASTER_ADMIN"] as Role[]) expect(canChangePaymentStatus(as(role))).toBe(true);
    for (const role of ["PARTNER", "AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT"] as Role[]) expect(canChangePaymentStatus(as(role))).toBe(false);
  });

  it("lets Admin see every client but change only the payment status", () => {
    const client = { ownerId: "o", managerId: "m", partnerId: "p" };
    expect(canEditClient(as("ADMIN"), client)).toBe(false);
    expect(canCreateClient(as("ADMIN"))).toBe(false);
    for (const role of ["MASTER_ADMIN", "AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT"] as Role[]) expect(canEditClient(as(role), client)).toBe(true);
    expect(clientListFilter(as("ADMIN"))).toEqual({});
  });
});
