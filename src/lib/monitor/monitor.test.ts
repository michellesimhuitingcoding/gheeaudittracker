import { onServiceTeamWhere } from "@/lib/teams/service-team";
import { describe, expect, it } from "vitest";
import {
  assess,
  assessAudit,
  assessTax,
  auditWaiting,
  byUrgency,
  canViewMonitor,
  matchesMonitorFilter,
  parseMonitorFilter,
  taxWaiting,
  waitingText,
} from "@/lib/monitor/monitor";

const today = "2026-12-16";
const people = { managerId: "m", partnerId: "p", seniorId: "s", signingPartnerIds: ["sp"], assignedStaffIds: ["a1"] };

describe("audit flags", () => {
  it("is green with no audit, and for a job that moved recently", () => {
    expect(assessAudit(null, today).flag).toBe("green");
    expect(assessAudit({ stage: "IN_PROGRESS", daysInStage: 3, preAuditDeadline: null }, today).flag).toBe("green");
  });

  it("turns amber from 8 days and red past 14", () => {
    expect(assessAudit({ stage: "IN_PROGRESS", daysInStage: 7, preAuditDeadline: null }, today).flag).toBe("green");
    expect(assessAudit({ stage: "IN_PROGRESS", daysInStage: 8, preAuditDeadline: null }, today)).toMatchObject({ flag: "amber" });
    expect(assessAudit({ stage: "IN_PROGRESS", daysInStage: 14, preAuditDeadline: null }, today).flag).toBe("amber");
    expect(assessAudit({ stage: "IN_PROGRESS", daysInStage: 15, preAuditDeadline: null }, today)).toMatchObject({
      flag: "red",
      stuck: true,
      reasons: ["Audit stuck 15 days at 4. In progress"],
    });
  });

  it("is red once the pre-audit deadline has passed before fieldwork starts, not after", () => {
    const late = { stage: "PRE_AUDIT" as const, daysInStage: 2, preAuditDeadline: "2026-12-10" };
    expect(assessAudit(late, today)).toMatchObject({ flag: "red", overdue: false, preAuditLate: true });
    expect(assessAudit({ ...late, stage: "IN_PROGRESS" }, today).flag).toBe("green");
    expect(assessAudit({ ...late, preAuditDeadline: "2026-12-20" }, today).flag).toBe("green");
  });
});

describe("tax flags", () => {
  const job = (dueDate: string | null, stage: "PREPARING" | "FILED" = "PREPARING") => ({ form: "FORM_C" as const, title: "", stage, dueDate });

  it("is red when overdue or due within 14 days, amber within 30, green beyond", () => {
    expect(assessTax([job("2026-12-10")], today)).toMatchObject({ flag: "red", overdue: true, reasons: ["Form C overdue 6 days"] });
    expect(assessTax([job("2026-12-30")], today)).toMatchObject({ flag: "red", due30: true });
    expect(assessTax([job("2027-01-10")], today)).toMatchObject({ flag: "amber", due30: true });
    expect(assessTax([job("2027-02-01")], today)).toMatchObject({ flag: "green", due30: false });
  });

  it("turns amber when a job due soon has had no activity", () => {
    expect(assessTax([{ ...job("2027-02-15"), quietDays: 16 }], today)).toMatchObject({
      flag: "amber",
      reasons: ["Form C: no activity for 16 days"],
    });
    expect(assessTax([{ ...job("2027-02-15"), quietDays: null }], today).flag).toBe("green");
  });

  it("ignores filed jobs and jobs with no due date", () => {
    expect(assessTax([job("2026-12-01", "FILED")], today).flag).toBe("green");
    expect(assessTax([job(null)], today).flag).toBe("green");
  });

  it("takes the worst of audit and tax", () => {
    const row = assess({ stage: "IN_PROGRESS", daysInStage: 9, preAuditDeadline: null }, [job("2026-12-10")], today);
    expect(row.flag).toBe("red");
    expect(row.reasons).toEqual(["Form C overdue 6 days", "No audit update for 9 days"]);
  });
});

describe("closing steps", () => {
  it("counts printing and billing as closing, and leaves a complete audit alone", () => {
    expect(assessAudit({ stage: "PRINTING", daysInStage: 2, preAuditDeadline: null }, today)).toMatchObject({ flag: "green", closing: true });
    expect(assessAudit({ stage: "BILL", daysInStage: 16, preAuditDeadline: null }, today)).toMatchObject({ flag: "red", closing: true, stuck: true });
    expect(assessAudit({ stage: "DESPATCH", daysInStage: 20, preAuditDeadline: null }, today)).toMatchObject({ flag: "green", closing: false });
    expect(assessAudit({ stage: "DESPATCH", daysInStage: 200, preAuditDeadline: null }, today)).toMatchObject({ flag: "green", stuck: false, reasons: [] });
    expect(assessAudit({ stage: "FINALISATION", daysInStage: 1, preAuditDeadline: null }, today).closing).toBe(false);
  });

  it("waits on the Partner at pre-audit, and on the Manager once the Partner hands the job over", () => {
    // Without a Pre-Audit form there is nothing for the Partner to approve: it is the team's turn.
    expect(auditWaiting("PRE_AUDIT", people)).toEqual({ who: "Staff", ids: ["s"] });
    expect(auditWaiting("PRE_AUDIT", people, true)).toEqual({ who: "Manager", ids: ["m"] });
  });

  it("says printing and billing wait on Audit Admin and Admin, until one is done", () => {
    expect(auditWaiting("PRINTING", people)).toEqual({ who: "Audit Admin and Admin", ids: [] });
    expect(auditWaiting("PRINTING", people, false, { printed: true, billed: false })).toEqual({ who: "Admin", ids: [] });
    expect(auditWaiting("PRINTING", people, false, { printed: false, billed: true })).toEqual({ who: "Audit Admin", ids: [] });
    expect(auditWaiting("DESPATCH", people)).toEqual({ who: "Staff", ids: ["s"] });
    expect(matchesMonitorFilter("closing", { overdue: false, due30: false, stuck: false, closing: true })).toBe(true);
  });
});

describe("who it is waiting on", () => {
  it("follows the stage", () => {
    expect(auditWaiting("MANAGER_REVIEW", people)).toEqual({ who: "Manager", ids: ["m"] });
    expect(auditWaiting("PARTNER_REVIEW", people)).toEqual({ who: "Partner", ids: ["p", "sp"] });
    expect(auditWaiting("IN_PROGRESS", people)).toEqual({ who: "Staff", ids: ["s"] });
    expect(taxWaiting("CLIENT_OK", people)).toEqual({ who: "Client", ids: [] });
    expect(taxWaiting("PREPARING", { ...people, seniorId: null })).toEqual({ who: "Staff", ids: ["a1"] });
  });

  it("says it in words", () => {
    const audit = { stage: "MANAGER_REVIEW" as const, daysInStage: 1, preAuditDeadline: null };
    const tax = [{ form: "FORM_B" as const, title: "", stage: "CLIENT_OK" as const, dueDate: "2027-06-30" }];
    expect(waitingText(audit, tax, people)).toBe("Audit: Manager · Tax: Client");
    expect(waitingText(null, [], people)).toBe("—");
  });
});

describe("filters and order", () => {
  it("parses the filter and matches the tiles", () => {
    expect(parseMonitorFilter("nonsense")).toBe("all");
    expect(parseMonitorFilter("stuck")).toBe("stuck");
    const row = { overdue: true, due30: false, stuck: false, closing: false };
    expect(matchesMonitorFilter("overdue", row)).toBe(true);
    expect(matchesMonitorFilter("stuck", row)).toBe(false);
  });

  it("puts the worst clients first", () => {
    const rows = [
      { flag: "green" as const, nextDue: null, daysInStage: 0, name: "Alpha" },
      { flag: "red" as const, nextDue: "2026-12-30", daysInStage: 0, name: "Zed" },
      { flag: "red" as const, nextDue: "2026-12-10", daysInStage: 0, name: "Mid" },
      { flag: "amber" as const, nextDue: "2027-01-05", daysInStage: 9, name: "Beta" },
    ];
    expect([...rows].sort(byUrgency).map((row) => row.name)).toEqual(["Mid", "Zed", "Beta", "Alpha"]);
  });

  it("is for managers, partners and admins", () => {
    expect(canViewMonitor("MANAGER")).toBe(true);
    expect(canViewMonitor("PARTNER")).toBe(true);
    expect(canViewMonitor("SENIOR_1")).toBe(false);
    expect(canViewMonitor("SECRETARIAL")).toBe(false);
  });
});

describe("who watches the firm (C4)", () => {
  it("lets every Partner monitor the whole firm, and does not open the monitor to Secretarial", async () => {
    const { clientListFilter } = await import("@/lib/clients/permissions");
    expect(clientListFilter({ id: "p", role: "PARTNER" })).toEqual({});
    expect(clientListFilter({ id: "p", role: "PARTNER" }, { mine: true })).toEqual({ OR: [{ partnerId: "p" }, { ownerId: "p" }, onServiceTeamWhere("p")] });
    const { MONITOR_ROLES, canViewMonitor } = await import("@/lib/monitor/monitor");
    expect(canViewMonitor("SECRETARIAL")).toBe(false);
    expect(canViewMonitor("SECRETARIAL_ASSISTANT")).toBe(false);
    expect(MONITOR_ROLES).toContain("PARTNER");
  });
});
