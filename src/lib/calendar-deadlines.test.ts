import { describe, expect, it } from "vitest";
import { type DeadlineClient, statutoryDeadlines } from "@/lib/calendar-deadlines";

const client = (extra: Partial<DeadlineClient> = {}): DeadlineClient => ({
  id: "c1",
  entityType: "SDN_BHD",
  services: ["AUDIT", "TAX"],
  fyeDay: 30,
  fyeMonth: 6,
  incorporationDate: new Date("2020-11-05T00:00:00Z"),
  closing: false,
  ...extra,
});
const in2026 = (clients: DeadlineClient[]) => statutoryDeadlines(clients, [], "2026-12-01", "2026-12-31");
const find = (rows: ReturnType<typeof in2026>, label: string) => rows.filter((row) => row.label === label);

describe("statutoryDeadlines", () => {
  it("lists what is due with its year end, once for clients that share it", () => {
    const rows = in2026([client(), client({ id: "c2" })]);
    expect(find(rows, "Audit")).toEqual([{ date: "2026-12-31", kind: "AUDIT", label: "Audit", yearEnd: "2026-06-30" }]);
    expect(find(rows, "CP204 revision, 6th month")).toEqual([
      { date: "2026-12-15", kind: "CP204", label: "CP204 revision, 6th month", yearEnd: "2027-06-30" },
    ]);
    expect(find(rows, "SSM annual return (incorporated in November)")[0].date).toBe("2026-12-05");
  });

  it("shows a client's extended SSM date in place of the usual one", () => {
    const extensions = [{ kind: "ANNUAL_RETURN" as const, forDate: new Date("2026-11-05T00:00:00Z"), newDue: new Date("2026-12-28T00:00:00Z") }];
    const rows = in2026([client({ extensions })]);
    expect(find(rows, "SSM annual return (incorporated in November) (extended)")[0].date).toBe("2026-12-28");
    expect(find(rows, "SSM annual return (incorporated in November)")).toEqual([]);
  });

  it("works out CP204 submission 30 days before the basis period", () => {
    expect(find(in2026([client({ fyeDay: 31, fyeMonth: 12 })]), "CP204 submission")).toEqual([
      { date: "2026-12-01", kind: "CP204", label: "CP204 submission", yearEnd: "2027-12-31" },
    ]);
  });

  it("gives nothing for a client that is closing", () => {
    expect(in2026([client({ closing: true })])).toEqual([]);
  });

  it("uses an open tax job's own due date in place of the worked-out one", () => {
    const rows = statutoryDeadlines(
      [client({ fyeDay: 31, fyeMonth: 5 })],
      [{ clientId: "c1", form: "FORM_C", title: "", periodEnd: new Date("2026-05-31T00:00:00Z"), dueDate: new Date("2027-01-15T00:00:00Z"), finished: false, revisions: [] }],
      "2026-12-01",
      "2027-01-31",
    );
    expect(rows.filter((row) => row.label === "Form C").map((row) => row.date)).toEqual(["2027-01-15"]);
  });
});
