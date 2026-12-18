import { describe, expect, it } from "vitest";
import { cp204Rows, type Cp204Job } from "@/lib/tax/cp204";

const job = (id: string, name: string, reminders: Cp204Job["reminders"]): Cp204Job => ({ id, client: { id: `c-${id}`, name }, periodEnd: "2027-12-31", stage: "Submitted", reminders });
const r = (month: number, status: "OPEN" | "REVISED" | "NO_CHANGE", opensOn: string, dueOn: string) => ({ month, status, opensOn, dueOn, submittedOn: null });

describe("CP204 follow-up", () => {
  const today = "2027-07-10";
  const rows = cp204Rows(
    [
      job("a", "Alpha", [r(6, "NO_CHANGE", "2027-06-01", "2027-06-20"), r(9, "OPEN", "2027-09-01", "2027-09-20"), r(11, "OPEN", "2027-11-01", "2027-11-20")]),
      job("b", "Beta", [r(6, "OPEN", "2027-06-01", "2027-06-20"), r(9, "OPEN", "2027-09-01", "2027-09-20"), r(11, "OPEN", "2027-11-01", "2027-11-20")]),
      job("c", "Gamma", [r(6, "OPEN", "2027-07-01", "2027-07-25"), r(9, "OPEN", "2027-09-01", "2027-09-20"), r(11, "OPEN", "2027-11-01", "2027-11-20")]),
      job("d", "Delta", [r(6, "REVISED", "2027-06-01", "2027-06-20"), r(9, "NO_CHANGE", "2027-09-01", "2027-09-20"), r(11, "REVISED", "2027-11-01", "2027-11-20")]),
    ],
    today,
  );

  it("puts overdue first, then those to ask now, then the next due, with answered ones last", () => {
    expect(rows.map((row) => row.client)).toEqual(["Beta", "Gamma", "Alpha", "Delta"]);
    expect(rows[0].next).toMatchObject({ month: 6, state: "overdue" });
    expect(rows[1].next).toMatchObject({ month: 6, state: "open" });
    expect(rows[2].next).toMatchObject({ month: 9, state: "later" });
    expect(rows[3].next).toBeNull();
  });

  it("labels each reminder", () => {
    expect(rows[2].reminders.map((reminder) => reminder.label)).toEqual(["No change", "Not yet", "Not yet"]);
    expect(rows[3].reminders.map((reminder) => reminder.label)).toEqual(["Revised", "No change", "Revised"]);
    expect(rows[0].reminders[0].label).toBe("Overdue");
    expect(rows[1].reminders[0].label).toBe("Ask the client");
  });
});
