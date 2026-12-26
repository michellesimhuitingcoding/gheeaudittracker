import { describe, expect, it } from "vitest";
import { accountItems, commencementBlockers, parseContent, submissionProblems } from "@/lib/preaudit/content";
import { validContent, validReview } from "@/lib/preaudit/fixtures";

describe("the Manager's marked checklist", () => {
  it("is optional: an empty checklist blocks neither submission nor approval, and old saved forms still read", () => {
    const content = validContent();
    const facts = { salesRecorded: false, needsStockCount: false, needsCashCount: false, needsPpeSighting: false };
    expect(submissionProblems(content, facts)).toEqual([]);
    expect(commencementBlockers(content, validReview())).toEqual(commencementBlockers({ ...content, checklist: { ...content.checklist, profitLoss: { status: "OUTSTANDING", note: "x", evidenceRef: "" } } }, validReview()));
    const older = { ...content } as Record<string, unknown>;
    delete older.checklist;
    expect(parseContent(older).checklist.profitLoss.status).toBe("NOT_CHECKED");
  });

  it("counts the six marked account items, debtors and creditors sharing the ageing status", () => {
    const content = validContent();
    content.documents.ageing.status = "INCOMPLETE";
    const items = accountItems(content);
    expect(items).toHaveLength(6);
    expect(items.filter((item) => item.status === "INCOMPLETE").map((item) => item.label)).toEqual(["Debtors listing", "Creditors listing"]);
  });
});
