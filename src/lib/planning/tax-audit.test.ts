import { describe, expect, it } from "vitest";
import { isTaxAudit } from "@/lib/planning/capacity";

describe("tax audit jobs", () => {
  it("are the other tax services named as a tax audit or investigation", () => {
    for (const title of ["Tax audit or investigation", "LHDN Tax Audit YA 2023", "Audit cukai", "Siasatan LHDN"]) expect(isTaxAudit({ form: "OTHER", title })).toBe(true);
    for (const title of ["Stamp duty", "Tax advisory", "RPGT: disposal of property"]) expect(isTaxAudit({ form: "OTHER", title })).toBe(false);
    expect(isTaxAudit({ form: "FORM_C", title: "after tax audit" })).toBe(false);
  });
});
