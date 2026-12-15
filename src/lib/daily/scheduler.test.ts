import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHECK_EVERY_MS, startDaily } from "./scheduler";

const HOUR = 60 * 60 * 1000;

describe("startDaily", () => {
  let stop = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    // 11 pm in Malaysia.
    vi.setSystemTime(new Date("2026-12-15T15:00:00Z"));
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("runs at start, then once when the Malaysian date changes", async () => {
    const task = vi.fn().mockResolvedValue(undefined);
    stop = startDaily(task);
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(HOUR - CHECK_EVERY_MS);
    expect(task).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(task).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(23 * HOUR);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it("tries again after a failure", async () => {
    const logged = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    const task = vi.fn().mockRejectedValueOnce(new Error("database is down")).mockResolvedValue(undefined);
    stop = startDaily(task);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(task).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledTimes(1);
  });
});
