import { describe, expect, it } from "vitest";
import { canAdvanceLock, canViewBilling } from "@/lib/timesheet/lock";

describe("Master Admin and billing", () => {
  it("reads Budget & billing but moves nothing", () => {
    const client = { managerId: "m1", partnerId: "p1" };
    expect(canViewBilling("MASTER_ADMIN")).toBe(true);
    expect(canViewBilling("SENIOR_1")).toBe(false);
    expect(canAdvanceLock({ id: "x", role: "MASTER_ADMIN" }, client, "REVIEWED")).toBe(false);
    expect(canAdvanceLock({ id: "x", role: "MASTER_ADMIN" }, client, "BILLED")).toBe(false);
  });
});

describe("canAdvanceLock", () => {
  const client = { managerId: "m1", partnerId: "p1" };

  it("lets only the client's Manager or Partner mark Reviewed", () => {
    expect(canAdvanceLock({ id: "m1", role: "MANAGER" }, client, "REVIEWED")).toBe(true);
    expect(canAdvanceLock({ id: "p1", role: "PARTNER" }, client, "REVIEWED")).toBe(true);
    expect(canAdvanceLock({ id: "m2", role: "MANAGER" }, client, "REVIEWED")).toBe(false);
    expect(canAdvanceLock({ id: "a1", role: "ADMIN" }, client, "REVIEWED")).toBe(false);
    expect(canAdvanceLock({ id: "s1", role: "SENIOR_1" }, client, "REVIEWED")).toBe(false);
  });

  it("lets the client's Manager or Partner, or any Admin, mark Billed", () => {
    expect(canAdvanceLock({ id: "m1", role: "MANAGER" }, client, "BILLED")).toBe(true);
    expect(canAdvanceLock({ id: "p1", role: "PARTNER" }, client, "BILLED")).toBe(true);
    expect(canAdvanceLock({ id: "a1", role: "ADMIN" }, client, "BILLED")).toBe(true);
    expect(canAdvanceLock({ id: "p2", role: "PARTNER" }, client, "BILLED")).toBe(false);
    expect(canAdvanceLock({ id: "x", role: "MASTER_ADMIN" }, client, "BILLED")).toBe(false);
  });

  it("never allows moving back to Open", () => {
    expect(canAdvanceLock({ id: "m1", role: "MANAGER" }, client, "OPEN")).toBe(false);
  });
});
