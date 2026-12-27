import { describe, expect, it } from "vitest";
import { urgentGroupOf } from "@/lib/home/urgent-group-rule";

describe("urgent outstanding groups", () => {
  it("puts each line in one group", () => {
    expect(urgentGroupOf({ audit: true, entityType: "SDN_BHD" })).toBe("audit");
    expect(urgentGroupOf({ audit: false, entityType: "SDN_BHD", form: "FORM_C" })).toBe("tax");
    for (const entityType of ["ENTERPRISE", "PARTNERSHIP", "ASSOCIATION"] as const) expect(urgentGroupOf({ audit: false, entityType })).toBe("sole");
    expect(urgentGroupOf({ audit: false, entityType: "PARTNERSHIP", form: "OTHER" })).toBe("other");
  });
});
