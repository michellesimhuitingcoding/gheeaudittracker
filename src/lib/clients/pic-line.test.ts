import { describe, expect, it } from "vitest";
import { picLine } from "@/lib/clients/pic-line";

describe("picLine", () => {
  it("puts the assisting staff beside the person in charge", () => {
    expect(picLine("Ben", ["Chong", "Aisha"])).toBe("Ben (with Aisha, Chong)");
    expect(picLine("Ben", [])).toBe("Ben");
    expect(picLine("Ben", ["Ben", "Ben"])).toBe("Ben");
    expect(picLine(null, [])).toBe("—");
    expect(picLine(null, ["Aisha"], "No PIC")).toBe("No PIC (with Aisha)");
  });
});
