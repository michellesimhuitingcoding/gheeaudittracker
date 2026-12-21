import { describe, expect, it } from "vitest";
import { attentionFor, buildCapacity, isBacklog, latestEndedYearEnd, mayReadAwayReason, mixOf, type CapClient, type CapJob, type CapStaff } from "@/lib/planning/capacity";
import { isLeadershipRole, isManagerRole } from "@/lib/roles";

const TODAY = "2026-12-21";

const staff = (id: string, extra: Partial<CapStaff> = {}): CapStaff => ({ id, name: id.toUpperCase(), role: "SENIOR_1", active: true, lastDay: null, awayFrom: null, awayTo: null, awayReason: null, ...extra });
const client = (id: string, extra: Partial<CapClient> = {}): CapClient => ({
  id,
  name: `Co ${id}`,
  dormant: false,
  investmentHolding: null,
  partnerId: "p",
  standing: { managerIds: ["m"], seniorId: "s1", assistantIds: [] },
  periodEnds: [],
  computedLastYearEnd: "2025-12-31",
  ...extra,
});
const job = (id: string, clientId: string, extra: Partial<CapJob> = {}): CapJob => ({ kind: "audit", id, clientId, label: id, periodEnd: "2025-12-31", periodLinked: true, due: "2026-07-30", periodTeam: null, ...extra });
const people = [staff("m", { role: "MANAGER" }), staff("p", { role: "PARTNER" }), staff("s1"), staff("s2"), staff("j1", { role: "JUNIOR_1" })];
const row = (rows: ReturnType<typeof buildCapacity>["rows"], id: string) => rows.find((r) => r.id === id)!;

describe("mixOf", () => {
  it("counts dormant and investment holding separately; one company can be both", () => {
    expect(mixOf([{ dormant: false, investmentHolding: false }, { dormant: true, investmentHolding: true }, { dormant: false, investmentHolding: true }, { dormant: true, investmentHolding: null }])).toEqual({ companies: 4, dormant: 2, investmentHolding: 2, active: 2 });
  });
});

describe("period-specific responsibility", () => {
  it("credits an older job to the team recorded for its period, not today's standing team", () => {
    const c = client("a", { standing: { managerIds: ["m"], seniorId: "s2", assistantIds: [] } });
    const { rows } = buildCapacity({ today: TODAY, staff: people, clients: [c], unopened: [], jobs: [job("old", "a", { periodTeam: { managerIds: ["m"], seniorId: "s1", assistantIds: ["j1"] } }), job("new", "a", { periodEnd: "2026-12-31", periodTeam: null })] });
    expect(row(rows, "s1").auditJobs).toBe(1);
    expect(row(rows, "j1").auditJobs).toBe(1);
    expect(row(rows, "s2").auditJobs).toBe(1);
    // The standing portfolio is today's.
    expect(row(rows, "s2").asPic.companies).toBe(1);
    expect(row(rows, "s1").asPic.companies).toBe(0);
  });

  it("counts audit and tax jobs separately", () => {
    const { rows } = buildCapacity({ today: TODAY, staff: people, clients: [client("a")], unopened: [], jobs: [job("au", "a"), job("fc", "a", { kind: "tax" }), job("e", "a", { kind: "tax", periodLinked: false })] });
    expect([row(rows, "s1").auditJobs, row(rows, "s1").taxJobs]).toEqual([1, 2]);
    expect([row(rows, "m").auditJobs, row(rows, "m").taxJobs]).toEqual([1, 2]);
  });
});

describe("backlog, overdue and not yet opened are separate", () => {
  it("finds the latest ended year end from recorded periods, or the FYE when it is later than every recorded period", () => {
    expect(latestEndedYearEnd({ periodEnds: ["2024-12-31", "2025-12-31"], computedLastYearEnd: "2025-12-31" }, TODAY)).toBe("2025-12-31");
    expect(latestEndedYearEnd({ periodEnds: ["2024-12-31"], computedLastYearEnd: "2025-12-31" }, TODAY)).toBe("2025-12-31");
    // An extended period already recorded (to 30/06/2027) is not overridden by the company's new FYE.
    expect(latestEndedYearEnd({ periodEnds: ["2025-12-31", "2027-06-30"], computedLastYearEnd: "2026-06-30" }, TODAY)).toBe("2025-12-31");
  });

  it("counts an older period as backlog whether the newer job is open, finished, unopened or with another PIC", () => {
    // Newer period 2025 not opened at all, so only the FYE shows it has ended.
    expect(isBacklog({ periodEnd: "2024-12-31", periodLinked: true }, latestEndedYearEnd({ periodEnds: ["2024-12-31"], computedLastYearEnd: "2025-12-31" }, TODAY))).toBe(true);
    // The latest ended period itself is not backlog.
    expect(isBacklog({ periodEnd: "2025-12-31", periodLinked: true }, "2025-12-31")).toBe(false);
    // Calendar-year forms are judged by due date only.
    expect(isBacklog({ periodEnd: "2024-12-31", periodLinked: false }, "2025-12-31")).toBe(false);
    const c = client("a", { periodEnds: ["2024-12-31", "2025-12-31"], standing: { managerIds: ["m"], seniorId: "s2", assistantIds: [] } });
    // FY2024 still open with s1; FY2025 (finished, so not in the open list) was with s2.
    const { rows } = buildCapacity({ today: TODAY, staff: people, clients: [c], unopened: [], jobs: [job("fy24", "a", { periodEnd: "2024-12-31", due: "2025-07-30", periodTeam: { managerIds: ["m"], seniorId: "s1", assistantIds: [] } })] });
    expect(row(rows, "s1")).toMatchObject({ backlog: 1, overdue: 1, unopened: 0 });
    expect(row(rows, "s2")).toMatchObject({ backlog: 0, overdue: 0 });
  });

  it("counts jobs not yet opened against the standing team, with overdue ones apart", () => {
    const { rows } = buildCapacity({ today: TODAY, staff: people, clients: [client("a")], jobs: [], unopened: [{ clientId: "a", label: "Audit 2025", due: "2026-07-30", overdue: true }, { clientId: "a", label: "Form C 2025", due: "2026-07-31", overdue: false }] });
    expect(row(rows, "s1")).toMatchObject({ unopened: 2, unopenedOverdue: 1, backlog: 0, overdue: 0 });
  });
});

describe("handover and missing assignments", () => {
  it("flags work due after a leaver's last day, never picks a replacement, and lets earlier work continue", () => {
    const leaving = [...people.filter((p) => p.id !== "s1"), staff("s1", { lastDay: "2027-01-31" })];
    const { rows, attention } = buildCapacity({
      today: TODAY,
      staff: leaving,
      clients: [client("a")],
      jobs: [job("before", "a", { due: "2027-01-15" }), job("after", "a", { due: "2027-07-30" })],
      unopened: [{ clientId: "a", label: "Form C 2026", due: "2027-07-31", overdue: false }],
    });
    expect(attention.filter((a) => a.kind === "HANDOVER_OPEN_JOB").map((a) => a.label)).toEqual(["after"]);
    expect(attention.some((a) => a.kind === "HANDOVER_UNOPENED")).toBe(true);
    expect(attention.some((a) => a.kind === "HANDOVER_STANDING")).toBe(true);
    // Still credited with both jobs: nothing is moved.
    expect(row(rows, "s1").auditJobs).toBe(2);
    expect(attention.every((a) => a.responsibleIds.includes("m") && a.responsibleIds.includes("p"))).toBe(true);
  });

  it("flags a resigned PIC, a resigned assistant and a job with no Manager; away staff are not flagged", () => {
    const team = [staff("m", { role: "MANAGER", active: false }), staff("p", { role: "PARTNER" }), staff("s1", { active: false }), staff("j1", { active: false }), staff("s2", { awayFrom: "2026-12-20", awayTo: "2026-12-31", awayReason: "Medical" })];
    const { rows, attention } = buildCapacity({ today: TODAY, staff: team, clients: [client("a"), client("b", { standing: { managerIds: [], seniorId: "s2", assistantIds: [] } })], unopened: [], jobs: [job("x", "a", { periodTeam: { managerIds: ["m"], seniorId: "s1", assistantIds: ["j1"] } }), job("y", "b")] });
    expect(attention.map((a) => a.kind).sort()).toEqual(["HANDOVER_STANDING", "HANDOVER_STANDING", "INACTIVE_ON_JOB", "NO_MANAGER", "NO_MANAGER", "NO_PIC"]);
    expect(attention.some((a) => a.staffName === "S2")).toBe(false);
    expect(rows.map((r) => r.id)).not.toContain("s1");
    expect(row(rows, "s2").away).toEqual({ from: "2026-12-20", to: "2026-12-31", reason: "Medical" });
  });
});

describe("who sees what", () => {
  it("shows the Away reason to the person, Manager grades, Partners and the Master Admin only", () => {
    expect(mayReadAwayReason({ id: "x", role: "JUNIOR_1" }, "x", isLeadershipRole)).toBe(true);
    expect(mayReadAwayReason({ id: "y", role: "JUNIOR_1" }, "x", isLeadershipRole)).toBe(false);
    expect(mayReadAwayReason({ id: "y", role: "SENIOR_1" }, "x", isLeadershipRole)).toBe(false);
    expect(mayReadAwayReason({ id: "y", role: "ADMIN" }, "x", isLeadershipRole)).toBe(false);
    for (const role of ["MANAGER", "PARTNER", "MASTER_ADMIN"] as const) expect(mayReadAwayReason({ id: "y", role }, "x", isLeadershipRole)).toBe(true);
  });

  it("shows attention items to the company's Manager, and firm-wide to Partners and the Master Admin; not to Seniors", () => {
    const items = [{ kind: "NO_PIC" as const, clientId: "a", clientName: "A", label: "x", responsibleIds: ["m", "p"] }];
    expect(attentionFor({ id: "m", role: "MANAGER" }, items, isManagerRole)).toHaveLength(1);
    expect(attentionFor({ id: "m2", role: "MANAGER" }, items, isManagerRole)).toHaveLength(0);
    expect(attentionFor({ id: "p2", role: "PARTNER" }, items, isManagerRole)).toHaveLength(1);
    expect(attentionFor({ id: "a", role: "MASTER_ADMIN" }, items, isManagerRole)).toHaveLength(1);
    expect(attentionFor({ id: "s", role: "SENIOR_1" }, items, isManagerRole)).toHaveLength(0);
  });
});
