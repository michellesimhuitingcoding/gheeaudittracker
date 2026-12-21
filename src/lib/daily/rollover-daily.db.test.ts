import { afterEach, describe, expect, it, vi } from "vitest";

// The daily scheduler's call to automatic rollover (sandbox). The real rollover is tested in planning/lifecycle.db.test.ts, where it
// can be limited to a few companies. Here the call itself is checked: made once per day-run, results passed on, failures contained.
const runRollover = vi.fn();
vi.mock("@/lib/planning/run", () => ({ runRollover: (...args: unknown[]) => runRollover(...args) }));

import { db } from "@/lib/db";
import { runDailyTasks } from "@/lib/daily/tasks";

describe("daily tasks call automatic rollover (database)", { timeout: 120000 }, () => {
  afterEach(() => runRollover.mockReset());

  it("calls rollover exactly once per day-run, as the system (no person), and reports what it did", async () => {
    runRollover.mockResolvedValue({ ok: true, run: { id: "r", opened: 3, held: 1, skipped: 0, failed: 0, recoveredRunId: null, stopped: false } });
    const out = await runDailyTasks();
    expect(runRollover).toHaveBeenCalledTimes(1);
    expect(runRollover).toHaveBeenCalledWith({ startedById: null });
    expect(out.rollover).toEqual({ opened: 3, held: 1, failed: 0, stopped: false });
  });

  it("a switched-off rollover reports null, and a rollover that throws does not stop the other daily tasks", async () => {
    runRollover.mockResolvedValueOnce({ ok: false, error: "Automatic rollover is switched off. Nothing was opened." });
    expect((await runDailyTasks()).rollover).toBeNull();
    const warn = vi.spyOn(process, "emitWarning").mockImplementation(() => undefined);
    runRollover.mockRejectedValueOnce(new Error("boom"));
    const out = await runDailyTasks();
    expect(out.rollover).toBeNull();
    expect(out).toHaveProperty("revisions");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Automatic rollover failed"));
    warn.mockRestore();
    await db.$disconnect();
  });
});
