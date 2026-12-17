import { describe, expect, it } from "vitest";
import { backupDay, backupName, pgEnvFrom, sortBackups, toDelete } from "@/lib/backup/files";

describe("backup files", () => {
  it("names files by date and time", () => {
    const name = backupName("2026-12-17", "09:05:00");
    expect(name).toBe("ghee-2026-12-17-090500.dump");
    expect(backupDay(name)).toBe("2026-12-17");
    expect(backupDay("notes.txt")).toBeNull();
  });

  it("keeps the newest and never touches other files", () => {
    const names = ["ghee-2026-12-01-090000.dump", "photo.jpg", "ghee-2026-12-03-090000.dump", "ghee-2026-12-02-090000.dump", "ghee-2026-12-04-090000.dump.part"];
    expect(sortBackups(names)[0]).toBe("ghee-2026-12-03-090000.dump");
    expect(toDelete(names, 2)).toEqual(["ghee-2026-12-01-090000.dump"]);
  });

  it("passes the database password through the environment", () => {
    expect(pgEnvFrom("postgresql://ghee:p%40ss@localhost:5433/tracker?schema=public")).toEqual({
      PGHOST: "localhost", PGPORT: "5433", PGUSER: "ghee", PGPASSWORD: "p@ss", PGDATABASE: "tracker",
    });
  });
});
