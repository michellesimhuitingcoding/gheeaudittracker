import { describe, expect, it } from "vitest";
import { buildWorkload, canViewWorkload, jobsHandledBy, unassignedJobs, type WorkloadJob } from "@/lib/workload/workload";

const job = (id: string, overrides: Partial<WorkloadJob> = {}): WorkloadJob => ({
  id,
  clientId: `c-${id}`,
  clientName: `Client ${id}`,
  year: 2026,
  stage: "IN_PROGRESS",
  daysInStage: 3,
  ownerId: "m1",
  managerId: "m1",
  partnerId: "p1",
  seniorId: null,
  assignedStaffIds: [],
  ...overrides,
});

const aida = { id: "j1", name: "Aida", role: "JUNIOR_1" } as const;
const chong = { id: "s1", name: "Chong", role: "SENIOR_1" } as const;
const farah = { id: "m1", name: "Farah", role: "MANAGER" } as const;
const hana = { id: "p1", name: "Hana", role: "PARTNER" } as const;

describe("who may open the workload page", () => {
  it("is everyone who handles jobs, not Secretarial", () => {
    for (const role of ["JUNIOR_1", "SENIOR_2", "AUDIT_ADMINISTRATIVE", "MANAGER", "PARTNER", "ADMIN", "MASTER_ADMIN"] as const) {
      expect(canViewWorkload(role)).toBe(true);
    }
    expect(canViewWorkload("SECRETARIAL")).toBe(false);
    expect(canViewWorkload("SECRETARIAL_ASSISTANT")).toBe(false);
  });
});

describe("jobsHandledBy", () => {
  const jobs = [
    job("a", { seniorId: "s1", assignedStaffIds: ["j1"], daysInStage: 5 }),
    job("b", { assignedStaffIds: ["j1"], daysInStage: 20 }),
    job("c", { managerId: "m2", partnerId: "p2", seniorId: "s1" }),
  ];

  it("gives Juniors and Seniors the jobs they are on, stalest first", () => {
    expect(jobsHandledBy(aida, jobs).map((j) => j.id)).toEqual(["b", "a"]);
    expect(jobsHandledBy(chong, jobs).map((j) => j.id)).toEqual(["a", "c"].sort());
  });

  it("gives Managers the jobs they manage and Partners those of their clients", () => {
    expect(jobsHandledBy(farah, jobs).map((j) => j.id)).toEqual(["b", "a"]);
    expect(jobsHandledBy(hana, jobs).map((j) => j.id)).toEqual(["b", "a"]);
  });
});

describe("unassignedJobs", () => {
  it("lists jobs with no PIC and no assigned staff", () => {
    const jobs = [job("a"), job("b", { seniorId: "s1" }), job("c", { assignedStaffIds: ["j1"] })];
    expect(unassignedJobs(jobs).map((j) => j.id)).toEqual(["a"]);
  });
});

describe("buildWorkload", () => {
  it("groups staff by grade, A to Z, leaves out Admin and Secretarial, and totals the jobs", () => {
    const staff = [
      { id: "j2", name: "Ben", role: "JUNIOR_1" },
      aida,
      farah,
      hana,
      { id: "a1", name: "Ali Admin", role: "ADMIN" },
      { id: "x1", name: "Siti", role: "SECRETARIAL" },
    ] as const;
    const result = buildWorkload(staff, [job("a", { assignedStaffIds: ["j1"] }), job("b", { daysInStage: 15 })]);
    expect(result.groups.map((g) => [g.label, g.members.map((m) => m.person.name)])).toEqual([
      ["Partner", ["Hana"]],
      ["Manager", ["Farah"]],
      ["Junior 1", ["Aida", "Ben"]],
    ]);
    expect(result.groups[2].members[1].jobs).toEqual([]);
    expect(result.unassigned.map((j) => j.id)).toEqual(["b"]);
    expect(result.totals).toEqual({ open: 2, stuck: 1 });
  });
});
