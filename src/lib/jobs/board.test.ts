import { describe, expect, it } from "vitest";
import {
  BOARD_COLUMNS,
  boardColumns,
  boardViewsFor,
  daysInStageTone,
  matchesBoardFilters,
  parseBoardFilters,
  parseBoardView,
  type BoardJob,
} from "@/lib/jobs/board";

const job = (id: string, stage: Parameters<typeof boardColumns>[0][number]["stage"], day: number) => ({
  id,
  stage,
  lastActivity: new Date(Date.UTC(2026, 0, day)),
});

describe("boardColumns", () => {
  it("has a not-started column then the 10 stages in order", () => {
    expect(BOARD_COLUMNS).toHaveLength(11);
    expect(BOARD_COLUMNS[0]).toBe("NOT_STARTED");
    expect(BOARD_COLUMNS[1]).toBe("DOCUMENTS_RECEIVED");
    expect(BOARD_COLUMNS[8]).toBe("FINAL_REVIEW");
    expect(BOARD_COLUMNS.slice(9)).toEqual(["PRINTING", "DESPATCH"]);
    expect(BOARD_COLUMNS).not.toContain("FINALISATION");
    expect(BOARD_COLUMNS).not.toContain("BILL");
  });

  it("puts each job in its stage column, stalest first, and keeps empty columns", () => {
    const columns = boardColumns([
      job("a", "IN_PROGRESS", 5),
      job("b", null, 3),
      job("c", "IN_PROGRESS", 1),
    ]);
    expect(columns.get("NOT_STARTED")!.map((j) => j.id)).toEqual(["b"]);
    expect(columns.get("IN_PROGRESS")!.map((j) => j.id)).toEqual(["c", "a"]);
    expect(columns.get("PRINTING")).toEqual([]);
  });

  it("shows a job left at the old Finalisation stage under Despatch instead of failing", () => {
    const columns = boardColumns([job("old", "FINALISATION", 2)]);
    expect(columns.get("DESPATCH")!.map((j) => j.id)).toEqual(["old"]);
  });
});

const boardJob = (overrides: Partial<BoardJob> = {}, client: Partial<BoardJob["client"]> = {}): BoardJob => ({
  stage: "IN_PROGRESS",
  year: 2026,
  daysInStage: 2,
  client: { managerId: "m1", ...client },
  ...overrides,
});

describe("board views", () => {
  it("gives each role its queues, default first", () => {
    expect(boardViewsFor("JUNIOR_1")).toEqual(["mine", "firm"]);
    expect(boardViewsFor("AUDIT_ADMINISTRATIVE")).toEqual(["mine", "firm"]);
    expect(boardViewsFor("MANAGER")).toEqual(["portfolio", "firm"]);
    expect(boardViewsFor("ASSISTANT_MANAGER")[0]).toBe("portfolio");
    expect(boardViewsFor("PARTNER")).toEqual(["firm"]);
    expect(boardViewsFor("ADMIN")).toEqual(["firm"]);
  });

  it("falls back to the default for a view the role may not use", () => {
    expect(parseBoardView("JUNIOR_1", "firm")).toBe("firm");
    expect(parseBoardView("JUNIOR_1", "portfolio")).toBe("mine");
    expect(parseBoardView("MANAGER", "docs")).toBe("portfolio");
    expect(parseBoardView("MANAGER", undefined)).toBe("portfolio");
    expect(parseBoardView("PARTNER", "firm")).toBe("firm");
    expect(parseBoardView("PARTNER", "review")).toBe("firm");
  });
});

describe("board filters", () => {
  it("filters by Manager and year", () => {
    expect(matchesBoardFilters(boardJob(), { managerId: "m1", year: 2026 })).toBe(true);
    expect(matchesBoardFilters(boardJob(), { managerId: "m2" })).toBe(false);
    expect(matchesBoardFilters(boardJob(), { year: 2025 })).toBe(false);
    expect(matchesBoardFilters(boardJob(), {})).toBe(true);
  });

  it("reads parameters and drops nonsense", () => {
    expect(parseBoardFilters({ managerId: " m1 ", year: "2026" })).toEqual({ managerId: "m1", year: 2026 });
    expect(parseBoardFilters({ managerId: "", year: "abc" })).toEqual({ managerId: undefined, year: undefined });
    expect(parseBoardFilters({ year: "3000" }).year).toBeUndefined();
  });

  it("colours days in stage: calm, gold past a week, alert past two", () => {
    expect([0, 7, 8, 14, 15].map(daysInStageTone)).toEqual(["cobalt", "cobalt", "gold", "gold", "alert"]);
  });
});
