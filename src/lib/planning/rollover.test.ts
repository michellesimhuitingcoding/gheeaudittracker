import { describe, expect, it } from "vitest";
import { currentPlan, planProblem, previewRow, targetPeriodEnd, unsuitable, type PlanCompany, type PlanStaff, type SavedPlan } from "@/lib/planning/rollover";

const TODAY = "2026-12-21";
const person = (id: string, over: Partial<PlanStaff> = {}): PlanStaff => ({ id, name: id.toUpperCase(), role: "SENIOR_1", active: true, lastDay: null, awayFrom: null, awayTo: null, ...over });
const staff = (...list: PlanStaff[]) => new Map(list.map((p) => [p.id, p]));
const company = (over: Partial<PlanCompany> = {}): PlanCompany => ({
  id: "c", name: "Co", managerIds: ["m"], partnerId: "p", standing: { seniorId: "a", assignedStaffIds: ["j"] }, fyeDay: 31, fyeMonth: 12,
  periodEnds: ["2025-12-31", "2026-12-31", "2027-12-31"], recordedEnds: ["2025-12-31"], unfinishedEnds: [], ...over,
});
const plan = (over: Partial<SavedPlan> = {}): SavedPlan => ({ id: "p1", periodEnd: "2026-12-31", seniorId: "b", assignedStaffIds: [], note: null, authorisedById: "m", authorisedByName: "M", authorisedAt: "2026-11-01T00:00:00Z", ...over });
const all = staff(person("m", { role: "MANAGER" }), person("a"), person("b"), person("j", { role: "JUNIOR_1" }));

describe("target period", () => {
  it("is the first period from the latest ended one that has no recorded team", () => {
    expect(targetPeriodEnd(company(), TODAY)).toBe("2026-12-31");
    expect(targetPeriodEnd(company({ recordedEnds: ["2025-12-31", "2026-12-31"] }), TODAY)).toBe("2027-12-31");
    expect(targetPeriodEnd(company({ recordedEnds: ["2025-12-31", "2026-12-31", "2027-12-31"] }), TODAY)).toBeNull();
  });
});

describe("rollover preview", () => {
  it("carries the standing team forward when there is no plan, with no approval needed", () => {
    const row = previewRow(company(), [], all, TODAY);
    expect(row).toMatchObject({ source: "CARRY_FORWARD", needsDecision: false, proposed: { seniorId: "a", assignedStaffIds: ["j"] } });
    expect(row.flags).toEqual([]);
  });

  it("uses the authorised saved plan for that period, and the newest version when saved again", () => {
    const older = plan({ id: "old", seniorId: "a", authorisedAt: "2026-10-01T00:00:00Z" });
    expect(currentPlan([older, plan()], "2026-12-31")?.id).toBe("p1");
    expect(currentPlan([plan({ periodEnd: "2027-12-31" })], "2026-12-31")).toBeNull();
    expect(previewRow(company(), [older, plan()], all, TODAY)).toMatchObject({ source: "PLAN", proposed: { seniorId: "b" } });
  });

  it("never gives work to an inactive or resigned person: flags it and leaves the person out, choosing no replacement", () => {
    const gone = staff(person("m", { role: "MANAGER" }), person("a", { active: false }), person("j", { role: "JUNIOR_1", active: false }), person("b"));
    const row = previewRow(company(), [], gone, TODAY);
    expect(row.proposed).toEqual({ seniorId: null, assignedStaffIds: [] });
    expect(row.needsDecision).toBe(true);
    expect(row.flags.map((f) => f.kind).sort()).toEqual(["ASSISTANT_UNSUITABLE", "PIC_UNSUITABLE"]);
  });

  it("treats a person serving notice as unsuitable for future work", () => {
    const leaving = staff(person("m", { role: "MANAGER" }), person("a", { lastDay: "2027-01-31" }), person("j", { role: "JUNIOR_1" }));
    const row = previewRow(company(), [], leaving, TODAY);
    expect(row.proposed?.seniorId).toBeNull();
    expect(row.flags[0].text).toContain("leaving on 31/01/2027");
    expect(unsuitable(person("x", { lastDay: "2027-01-31" }))).toBe("leaving on 31/01/2027");
  });

  it("treats Away as a warning only: the person stays on the proposal and nothing blocks", () => {
    const away = staff(person("m", { role: "MANAGER" }), person("a", { awayFrom: "2027-01-04", awayTo: "2027-01-15" }), person("j", { role: "JUNIOR_1" }));
    const row = previewRow(company(), [], away, TODAY);
    expect(row.proposed?.seniorId).toBe("a");
    expect(row.needsDecision).toBe(false);
    expect(row.flags).toEqual([expect.objectContaining({ kind: "AWAY", blocking: false })]);
  });

  it("flags a missing person in charge and a missing Manager so they stay visible", () => {
    const row = previewRow(company({ standing: { seniorId: null, assignedStaffIds: [] }, managerIds: [] }), [], all, TODAY);
    expect(row.flags.map((f) => f.kind).sort()).toEqual(["NO_MANAGER", "NO_PIC"]);
    expect(row.needsDecision).toBe(true);
  });

  it("never overwrites a recorded period and lists older unfinished periods as staying with their own team", () => {
    const done = previewRow(company({ recordedEnds: ["2025-12-31", "2026-12-31", "2027-12-31"] }), [], all, TODAY);
    expect(done).toMatchObject({ source: "ALREADY_RECORDED", proposed: null, periodEnd: null });
    const older = previewRow(company({ unfinishedEnds: ["2024-12-31", "2025-12-31"] }), [], all, TODAY);
    expect(older.olderUnfinished).toEqual(["2024-12-31", "2025-12-31"]);
    expect(older.proposed).not.toBeNull();
  });
});

describe("saving a plan", () => {
  const picRoles = ["SENIOR_1", "JUNIOR_1"] as never[];
  const assistantRoles = ["SENIOR_1", "JUNIOR_1"] as never[];
  it("refuses an inactive, leaving or wrong-role person and accepts a suitable team", () => {
    expect(planProblem({ seniorId: "b", assignedStaffIds: ["j"] }, all, picRoles, assistantRoles)).toBeNull();
    expect(planProblem({ seniorId: "x", assignedStaffIds: [] }, all, picRoles, assistantRoles)).toContain("not found");
    expect(planProblem({ seniorId: "b", assignedStaffIds: [] }, staff(person("b", { active: false })), picRoles, assistantRoles)).toContain("no longer active");
    expect(planProblem({ seniorId: "b", assignedStaffIds: [] }, staff(person("b", { lastDay: "2027-02-01" })), picRoles, assistantRoles)).toContain("leaving on");
    expect(planProblem({ seniorId: "m", assignedStaffIds: [] }, all, picRoles, assistantRoles)).toContain("Junior or Senior");
  });
});
