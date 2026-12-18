import { describe, expect, it } from "vitest";
import { dayLine, greeting } from "@/app/home-header";

describe("home header", () => {
  it("greets by the time of day", () => {
    expect([5, 11, 12, 17, 18, 23].map(greeting)).toEqual(["Good morning", "Good morning", "Good afternoon", "Good afternoon", "Good evening", "Good evening"]);
  });
  it("says in one line how the day looks", () => {
    expect([0, 1, 4].map(dayLine)).toEqual(["All clear today.", "One thing to do first.", "4 things to do first."]);
  });
});
