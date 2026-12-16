import { describe, expect, it } from "vitest";
import { navItemsFor } from "@/lib/navigation";
import { canManageClosures, canViewClosures } from "@/lib/closures/permissions";
import {
  closureBadgeLabel,
  closureStageLabel,
  inClosureFilter,
  isActiveClosure,
  nextClosureStage,
  parseClosureFilter,
} from "@/lib/closures/stages";
import { parseClientListSearch } from "@/lib/clients/list";

describe("closure stages", () => {
  it("names the same five stages differently on each track", () => {
    expect(closureStageLabel("STRIKE_OFF", "SSM_LODGEMENT_OR_LIQUIDATOR")).toBe("SSM Section 550 application lodged");
    expect(closureStageLabel("WINDING_UP", "SSM_LODGEMENT_OR_LIQUIDATOR")).toBe("Liquidator appointed and lodged");
    expect(closureStageLabel("STRIKE_OFF", "GAZETTE_OR_ASSET_REALISATION")).toBe("Gazette notice period");
    expect(closureStageLabel("WINDING_UP", "GAZETTE_OR_ASSET_REALISATION")).toBe("Asset realisation and final meeting");
    expect(closureStageLabel("STRIKE_OFF", "DISSOLVED_STRUCK_OFF")).toBe("Struck off");
    expect(closureStageLabel("WINDING_UP", "DISSOLVED_STRUCK_OFF")).toBe("Dissolved");
  });

  it("moves one stage at a time and stops at the end", () => {
    expect(nextClosureStage("RESOLUTION_CESSATION")).toBe("FINAL_ACCOUNTS_TAX_CLEARANCE");
    expect(nextClosureStage("GAZETTE_OR_ASSET_REALISATION")).toBe("DISSOLVED_STRUCK_OFF");
    expect(nextClosureStage("DISSOLVED_STRUCK_OFF")).toBeNull();
    expect(isActiveClosure("GAZETTE_OR_ASSET_REALISATION")).toBe(true);
    expect(isActiveClosure("DISSOLVED_STRUCK_OFF")).toBe(false);
  });

  it("badges the track while it runs and the outcome after", () => {
    expect(closureBadgeLabel("STRIKE_OFF", "RESOLUTION_CESSATION")).toBe("STRIKE OFF");
    expect(closureBadgeLabel("WINDING_UP", "FINAL_ACCOUNTS_TAX_CLEARANCE")).toBe("WINDING UP");
    expect(closureBadgeLabel("STRIKE_OFF", "DISSOLVED_STRUCK_OFF")).toBe("STRUCK OFF");
    expect(closureBadgeLabel("WINDING_UP", "DISSOLVED_STRUCK_OFF")).toBe("DISSOLVED");
  });

  it("filters the case list", () => {
    const running = { type: "WINDING_UP", stage: "RESOLUTION_CESSATION" } as const;
    const done = { type: "STRIKE_OFF", stage: "DISSOLVED_STRUCK_OFF" } as const;
    expect(inClosureFilter("active", running)).toBe(true);
    expect(inClosureFilter("active", done)).toBe(false);
    expect(inClosureFilter("winding-up", running)).toBe(true);
    expect(inClosureFilter("strike-off", running)).toBe(false);
    expect(inClosureFilter("finished", done)).toBe(true);
    expect(parseClosureFilter("nonsense")).toBe("active");
  });
});

describe("closure permissions", () => {
  it("lets the listed roles view and a smaller set change cases", () => {
    for (const role of ["SECRETARIAL", "SECRETARIAL_ASSISTANT", "PARTNER", "MANAGER", "SENIOR_MANAGER", "ASSISTANT_MANAGER", "ADMIN", "AUDIT_ADMIN_MANAGER", "MASTER_ADMIN"] as const) {
      expect(canViewClosures(role)).toBe(true);
    }
    for (const role of ["JUNIOR_1", "JUNIOR_2", "SENIOR_1", "SENIOR_2", "AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT"] as const) {
      expect(canViewClosures(role)).toBe(false);
    }
    for (const role of ["SECRETARIAL", "PARTNER", "MANAGER", "SENIOR_MANAGER", "ASSISTANT_MANAGER", "ADMIN"] as const) {
      expect(canManageClosures(role)).toBe(true);
    }
    for (const role of ["SECRETARIAL_ASSISTANT", "AUDIT_ADMIN_MANAGER", "MASTER_ADMIN", "SENIOR_1"] as const) {
      expect(canManageClosures(role)).toBe(false);
    }
  });

  it("shows the menu link only to roles that may view", () => {
    expect(navItemsFor({ id: "a", role: "SECRETARIAL" }).some((item) => item.key === "closures")).toBe(true);
    expect(navItemsFor({ id: "a", role: "JUNIOR_1" }).some((item) => item.key === "closures")).toBe(false);
  });

  it("adds Strike off and Winding up to the client list status row", () => {
    expect(parseClientListSearch({ state: "strike-off" }).state).toBe("strike-off");
    expect(parseClientListSearch({ state: "winding-up" }).state).toBe("winding-up");
  });
});
