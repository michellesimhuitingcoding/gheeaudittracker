import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { OPERATIONAL_ROLES } from "@/lib/roles";
import { PICKER_GROUPS, pickerGroups } from "./staff-picker";

const person = (name: string, role: Role) => ({ name, role });
const people = [
  person("zul", "JUNIOR_1"),
  person("Amy", "JUNIOR_1"),
  person("Ben", "SENIOR_2"),
  person("Cat", "MANAGER"),
];
const listed = (...args: [string?, string?]) =>
  pickerGroups(people, ...args).map((group) => [group.label, group.members.map((member) => member.name)]);

describe("pickerGroups", () => {
  it("has a group for every assignable grade", () => {
    expect(PICKER_GROUPS.map((group) => group.role).sort()).toEqual([...OPERATIONAL_ROLES].sort());
  });

  it("orders grades, then names A to Z, with past assignees under Other", () => {
    expect(listed()).toEqual([
      ["Senior 2", ["Ben"]],
      ["Junior 1", ["Amy", "zul"]],
      ["Other", ["Cat"]],
    ]);
  });

  it("applies the tab and the search", () => {
    expect(listed("junior-1", " AM ")).toEqual([["Junior 1", ["Amy"]]]);
    expect(listed("senior-1")).toEqual([]);
  });
});
