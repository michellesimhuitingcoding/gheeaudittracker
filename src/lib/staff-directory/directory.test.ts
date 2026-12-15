import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { ROLES } from "@/lib/roles";
import { GROUPS, groupStaff } from "./directory";

const person = (name: string, role: Role) => ({ name, role, email: `${name}@x.test`, staffId: name });

describe("staff directory", () => {
  it("puts every role except Master Admin in exactly one group", () => {
    const grouped = GROUPS.flatMap((group) => group.roles);
    expect([...grouped].sort()).toEqual(ROLES.filter((role) => role !== "MASTER_ADMIN").sort());
  });

  it("orders groups by hierarchy and names A to Z, ignoring case", () => {
    const groups = groupStaff([
      person("zul", "JUNIOR_1"),
      person("Amy", "JUNIOR_1"),
      person("Ben", "PARTNER"),
      person("Root", "MASTER_ADMIN"),
    ]);
    expect(groups.map((group) => [group.label, group.members.map((m) => m.name)])).toEqual([
      ["Partner", ["Ben"]],
      ["Junior 1", ["Amy", "zul"]],
    ]);
  });

  it("applies the grade filter and the search together", () => {
    const staff = [person("Amy", "SENIOR_1"), person("Ana", "SENIOR_2"), person("Abe", "MANAGER")];
    const names = (...args: [Parameters<typeof groupStaff>[1], string?]) =>
      groupStaff(staff, ...args).flatMap((group) => group.members.map((m) => m.name));
    expect(names("SENIORS")).toEqual(["Ana", "Amy"]);
    expect(names("SENIORS", " AMY@ ")).toEqual(["Amy"]);
    expect(names("JUNIORS")).toEqual([]);
  });
});
