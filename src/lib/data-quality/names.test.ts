import { describe, expect, it } from "vitest";
import { normaliseCompanyName, possibleDuplicates } from "./names";

describe("company name matching", () => {
  it("ignores case, punctuation and the company suffix", () => {
    expect(normaliseCompanyName("ABC Trading Sdn. Bhd.")).toBe("abc");
    expect(normaliseCompanyName("A.B.C  SDN BHD")).toBe("a b c");
    expect(normaliseCompanyName("Tan & Sons Sdn Bhd")).toBe("tan and sons");
    expect(normaliseCompanyName("Tan and Sons Berhad")).toBe("tan and sons");
  });

  it("groups likely duplicates and leaves different companies alone", () => {
    const list = [
      { id: "1", name: "Borneo Timber Sdn Bhd" },
      { id: "2", name: "BORNEO TIMBER SDN. BHD." },
      { id: "3", name: "Borneo Marine Sdn Bhd" },
      { id: "4", name: "Sdn Bhd" },
      { id: "5", name: "Berhad" },
    ];
    const groups = possibleDuplicates(list);
    expect(groups).toHaveLength(1);
    expect(groups[0].map((row) => row.id)).toEqual(["1", "2"]);
  });
});
