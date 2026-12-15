import { describe, expect, it } from "vitest";
import { activityTone, clientStatusTone, paymentTone, stageTone } from "./status-tones";

describe("status tones", () => {
  it("marks active clients cobalt and inactive ones muted", () => {
    expect(clientStatusTone("ACTIVE")).toBe("cobalt");
    expect(clientStatusTone("INACTIVE")).toBe("muted");
  });

  it("gives each payment status its tone", () => {
    expect(paymentTone("PAID")).toBe("cobalt");
    expect(paymentTone("PARTIAL")).toBe("gold");
    expect(paymentTone("UNPAID")).toBe("alert");
    expect(paymentTone("NOT_INVOICED")).toBe("muted");
  });

  it("treats Finalisation as done, other stages as in progress, no stage as not started", () => {
    expect(stageTone(null)).toBe("muted");
    expect(stageTone("IN_PROGRESS")).toBe("gold");
    expect(stageTone("MANAGER_REVIEW")).toBe("gold");
    expect(stageTone("FINALISATION")).toBe("cobalt");
  });

  it("maps the activity badge colours onto the palette", () => {
    expect(activityTone("green")).toBe("cobalt");
    expect(activityTone("yellow")).toBe("gold");
    expect(activityTone("red")).toBe("alert");
  });
});
