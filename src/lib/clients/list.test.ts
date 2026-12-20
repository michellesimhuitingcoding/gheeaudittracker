import { describe, expect, it } from "vitest";
import {
  clientListWhere,
  JUMP_LETTERS,
  letterOf,
  parseClientListSearch,
  updatedLabel,
  withLetterStarts,
} from "@/lib/clients/list";

const active = { state: "active" } as const;

describe("parseClientListSearch", () => {
  it("keeps known values and drops unknown ones", () => {
    expect(
      parseClientListSearch({ q: "  kenyalang ", entityType: "PLT", service: "HACK", state: "dormant" }),
    ).toEqual({
      q: "kenyalang",
      entityType: "PLT",
      service: undefined,
      state: "dormant",
      payment: undefined,
      managerId: undefined,
      partnerId: undefined,
    });
  });

  it("starts on active clients", () => {
    expect(parseClientListSearch({}).state).toBe("all");
    expect(parseClientListSearch({ state: "closed" }).state).toBe("all");
    expect(parseClientListSearch({ state: "all" }).state).toBe("all");
  });

  it("reads the Manager and Partner filters", () => {
    const search = parseClientListSearch({ managerId: " m1 ", partnerId: "p1" });
    expect(search.managerId).toBe("m1");
    expect(search.partnerId).toBe("p1");
  });
});

describe("clientListWhere", () => {
  it("always includes the visibility filter", () => {
    const visible = { managerId: "m1" };
    expect(clientListWhere(visible, { state: "all" })).toEqual({ AND: [visible, { removedAt: null }] });
  });

  it("narrows by status, and keeps removed companies apart", () => {
    expect(clientListWhere({}, active).AND).toContainEqual({ status: "ACTIVE", closureCase: { isNot: { withdrawnAt: null } } });
    expect(clientListWhere({}, { state: "dormant" }).AND).toContainEqual({ dormant: true });
    expect(clientListWhere({}, { state: "inactive" }).AND).toContainEqual({ status: "INACTIVE" });
    expect(clientListWhere({}, { state: "removed" }).AND).toContainEqual({ removedAt: { not: null } });
  });

  it("can narrow to clients with no Manager", () => {
    expect(clientListWhere({}, { ...active, managerId: "none" }).AND).toContainEqual({ managerId: null });
  });

  it("searches name, reg. no. and TIN", () => {
    const where = clientListWhere({}, { ...active, q: "2020 0101" });
    expect(where.AND).toContainEqual({
      OR: [
        { name: { contains: "2020 0101", mode: "insensitive" } },
        { regNo: { contains: "20200101" } },
        { tin: { contains: "20200101" } },
      ],
    });
  });

  it("leaves TINs out of the search when asked", () => {
    const where = clientListWhere({}, { ...active, q: "2020 0101" }, { includeTin: false });
    expect(JSON.stringify(where)).not.toContain("tin");
  });

  it("adds each chosen filter", () => {
    const where = clientListWhere({}, { ...active, service: "AUDIT", payment: "UNPAID", managerId: "m1", partnerId: "p1" });
    expect(where.AND).toContainEqual({ services: { has: "AUDIT" } });
    expect(where.AND).toContainEqual({ paymentStatus: "UNPAID" });
    expect(where.AND).toContainEqual({ OR: [{ managerId: "m1" }, { jointManagers: { some: { staffId: "m1", endsOn: null } } }] });
    expect(where.AND).toContainEqual({ partnerId: "p1" });
  });
});

describe("A–Z listing", () => {
  it("files names under their first letter, others under #", () => {
    expect(letterOf("  kenyalang Sdn Bhd")).toBe("K");
    expect(letterOf("8 Star Trading")).toBe("#");
    expect(JUMP_LETTERS).toHaveLength(27);
  });

  it("sorts A–Z ignoring case and marks the first client of each letter", () => {
    const list = withLetterStarts([{ name: "borneo" }, { name: "Ali" }, { name: "Alpha" }, { name: "8 Star" }]);
    expect(list.map((client) => [client.name, client.startsLetter])).toEqual([
      ["8 Star", "#"],
      ["Ali", "A"],
      ["Alpha", null],
      ["borneo", "B"],
    ]);
  });
});

describe("updatedLabel", () => {
  const now = new Date("2026-12-15T10:00:00Z");
  it("says how long ago and by whom", () => {
    expect(updatedLabel(new Date("2026-12-12T09:00:00Z"), "Aisha", now)).toBe("Updated 3d ago by Aisha");
    expect(updatedLabel(new Date("2026-12-15T01:00:00Z"), null, now)).toBe("Updated today");
  });
});

describe("year end filter", () => {
  it("narrows by the month and ignores anything else", () => {
    expect(JSON.stringify(clientListWhere({}, parseClientListSearch({ fyeMonth: "6" })))).toContain('"fyeMonth":6');
    expect(parseClientListSearch({ fyeMonth: "13" }).fyeMonth).toBeUndefined();
  });
});
