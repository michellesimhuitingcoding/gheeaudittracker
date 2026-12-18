import { afterEach, describe, expect, it, vi } from "vitest";
import { popupBlocker } from "./popup-tools";

afterEach(() => vi.unstubAllGlobals());

describe("popup blocker message", () => {
  it("explains each reason in plain words, and is null when pop-ups can work", () => {
    vi.stubGlobal("window", { isSecureContext: false });
    vi.stubGlobal("Notification", { permission: "default" });
    expect(popupBlocker()).toContain("not secure");

    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("Notification", { permission: "denied" });
    expect(popupBlocker()).toContain("blocking");

    vi.stubGlobal("Notification", { permission: "granted" });
    expect(popupBlocker()).toBeNull();

    vi.stubGlobal("Notification", undefined);
    expect(popupBlocker()).toContain("cannot show");
  });
});
