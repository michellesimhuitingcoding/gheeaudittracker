import { describe, expect, it } from "vitest";
import { paymentChangeOf } from "./payment-history";

describe("payment change from an audit entry", () => {
  it("reads a payment status change", () => {
    expect(paymentChangeOf({ paymentStatus: { from: "Not invoiced", to: "Partial" }, name: { from: "A", to: "B" } })).toEqual({ from: "Not invoiced", to: "Partial" });
  });
  it("ignores entries without one", () => {
    expect(paymentChangeOf({ name: { from: "A", to: "B" } })).toBeNull();
    expect(paymentChangeOf(null)).toBeNull();
    expect(paymentChangeOf([])).toBeNull();
    expect(paymentChangeOf({ paymentStatus: "Paid" })).toBeNull();
  });
});
