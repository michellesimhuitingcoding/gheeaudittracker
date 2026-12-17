import { describe, expect, it } from "vitest";
import { KINDS_BY_TAB, KIND_TITLES, TURN_KINDS, groupByClient, popupFor, notificationHref, turnKind, turnRecipients } from "@/lib/notifications/rules";
import type { NotificationKind } from "@/generated/prisma/enums";

const people = {
  managerId: "mgr",
  partnerId: "ptr",
  seniorId: "snr",
  signingPartnerIds: ["sp", "ptr"],
  assignedStaff: [
    { staffId: "jr", role: "JUNIOR_1" as const },
    { staffId: "adm", role: "ADMIN" as const },
  ],
};

describe("turnRecipients", () => {
  it("notifies only whoever works the stage", () => {
    expect(turnRecipients(null, people)).toEqual(["snr"]);
    expect(turnRecipients("IN_PROGRESS", people)).toEqual(["snr"]);
    expect(turnRecipients("MANAGER_REVIEW", people)).toEqual(["mgr"]);
    expect(turnRecipients("PARTNER_REVIEW", people)).toEqual(["ptr", "sp"]);
    // The Partner is asked to approve the pre-audit first; the Manager is only informed (and may approve instead).
    expect(turnRecipients("PRE_AUDIT", people)).toEqual(["ptr", "sp"]);
    expect(turnRecipients("CLEAR_REVIEW", people)).toEqual(["snr"]);
    expect(turnRecipients("FINAL_REVIEW", people)).toEqual(["mgr"]);
    expect(turnRecipients("FINALISATION", people)).toEqual([]);
    // Printing and billing are Admin's; the people on the client are not told (Admin is added when the move is saved).
    expect(turnRecipients("PRINTING", people)).toEqual([]);
    expect(turnRecipients("BILL", people)).toEqual([]);
    // At the last stage the person in charge confirms the despatch.
    expect(turnRecipients("DESPATCH", people)).toEqual([]); // complete: nobody's turn
  });

  it("falls back to assigned Juniors/Seniors when there is no Senior", () => {
    expect(turnRecipients("READY", { ...people, seniorId: null })).toEqual(["jr"]);
    expect(turnRecipients("MANAGER_REVIEW", { ...people, managerId: null })).toEqual([]);
  });
});

describe("groupByClient", () => {
  it("groups by client in first-seen order", () => {
    const groups = groupByClient([
      { id: 1, clientId: "a", clientName: "Miri" },
      { id: 2, clientId: "b", clientName: "Sibu" },
      { id: 3, clientId: "a", clientName: "Miri" },
    ]);
    expect(groups.map((group) => [group.clientName, group.items.map((item) => item.id)])).toEqual([
      ["Miri", [1, 3]],
      ["Sibu", [2]],
    ]);
  });
});

describe("notification kinds", () => {
  it("gives Manager and Partner review their own kinds and every other turn YOUR_TURN", () => {
    expect(turnKind("MANAGER_REVIEW")).toBe("MANAGER_REVIEW");
    expect(turnKind("PARTNER_REVIEW")).toBe("PARTNER_REVIEW");
    expect(turnKind("IN_PROGRESS")).toBe("YOUR_TURN");
    expect(turnKind(null)).toBe("YOUR_TURN");
  });

  it("files every kind under exactly one tab and gives it a heading", () => {
    const all = [...KINDS_BY_TAB.ACTION_REQUIRED, ...KINDS_BY_TAB.FYI];
    expect(new Set(all).size).toBe(all.length);
    expect(all.sort()).toEqual(Object.keys(KIND_TITLES).sort());
  });

  it("closes the kinds that wait for work when a job moves on", () => {
    expect(TURN_KINDS).toEqual(expect.arrayContaining(["YOUR_TURN", "MANAGER_REVIEW", "PARTNER_REVIEW", "DOCS_RECEIVED"]));
    expect(TURN_KINDS).not.toContain("JOB_ASSIGNED");
  });
});

describe("notificationHref", () => {
  const at = (kind: NotificationKind, ids: { jobId?: string; taxJobId?: string }) => notificationHref({ kind, clientId: "c1", ...ids });

  it("opens the card where the work is done", () => {
    expect(at("XBRL_WAITING", { jobId: "j" })).toBe("/jobs/j#secretarial");
    expect(at("PARTNER_QUERY", { jobId: "j" })).toBe("/jobs/j#queries");
    expect(at("DEADLINE_OVERDUE", { jobId: "j" })).toBe("/jobs/j#pre-audit");
    expect(at("DOCS_RECEIVED", { jobId: "j" })).toBe("/clients/c1#people");
    expect(at("DEADLINE_WEEK", { taxJobId: "t" })).toBe("/tax-jobs/t#due-date");
    expect(at("MANAGER_REVIEW", { taxJobId: "t" })).toBe("/tax-jobs/t#action");
    expect(at("REMARK_REQUESTED", {})).toBe("/clients/c1#remarks");
  });
});

describe("popupFor", () => {
  it("names the client and links to the card to act on", () => {
    const popup = popupFor({
      id: "n1",
      kind: "MANAGER_REVIEW",
      message: "FY 2026 is at 5. Manager review — your turn.",
      clientId: "c1",
      createdAt: new Date("2026-12-15T01:00:00Z"),
      client: { name: "Borneo Foods" },
      job: { year: 2026 },
      jobId: "j1",
    });
    expect(popup).toMatchObject({
      title: "Manager review",
      message: "Borneo Foods: FY 2026 is at 5. Manager review — your turn.",
      href: "/jobs/j1#action",
      createdAt: "2026-12-15T01:00:00.000Z",
    });
  });

  it("links to the client alone when there is no job", () => {
    const popup = popupFor({ id: "n2", kind: "JOB_ASSIGNED", message: "m", clientId: "c2", createdAt: new Date(), client: { name: "X" }, job: null });
    expect(popup.href).toBe("/clients/c2");
  });
});
