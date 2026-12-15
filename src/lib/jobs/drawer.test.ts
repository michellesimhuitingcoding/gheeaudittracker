import { describe, expect, it } from "vitest";
import { addHandoverPhrase, drawerHref, parseDrawer } from "@/lib/jobs/drawer";

describe("parseDrawer", () => {
  it("reads the client, year and tab, and ignores nonsense", () => {
    expect(parseDrawer({ drawer: "c1", fy: "2026", tab: "hours" })).toEqual({ clientId: "c1", year: 2026, tab: "hours" });
    expect(parseDrawer({ drawer: "c1", fy: "x", tab: "nope" })).toEqual({ clientId: "c1", year: undefined, tab: "progress" });
    expect(parseDrawer({ fy: "2026" })).toBeNull();
    expect(parseDrawer({ drawer: "  " })).toBeNull();
  });
});

describe("drawerHref", () => {
  it("keeps the page's own filters and adds the drawer", () => {
    expect(drawerHref("/jobs", { view: "firm", year: "2026" }, { clientId: "c1", year: 2026 })).toBe(
      "/jobs?view=firm&year=2026&drawer=c1&fy=2026",
    );
  });

  it("adds a tab only when it is not the first", () => {
    expect(drawerHref("/clients", {}, { clientId: "c1", tab: "details" })).toBe("/clients?drawer=c1&tab=details");
    expect(drawerHref("/clients", {}, { clientId: "c1", tab: "progress" })).toBe("/clients?drawer=c1");
  });

  it("closes by dropping only the drawer parameters", () => {
    expect(drawerHref("/clients", { show: "all", drawer: "c1", fy: "2026", tab: "hours" }, null)).toBe("/clients?show=all");
    expect(drawerHref("/clients", { drawer: "c1" }, null)).toBe("/clients");
  });
});

describe("addHandoverPhrase", () => {
  it("fills an empty note, appends after text, and never repeats", () => {
    expect(addHandoverPhrase("", "Queries cleared")).toBe("Queries cleared");
    expect(addHandoverPhrase("Bank rec done.", "Queries cleared")).toBe("Bank rec done; Queries cleared");
    expect(addHandoverPhrase("Queries cleared", "Queries cleared")).toBe("Queries cleared");
  });
});
