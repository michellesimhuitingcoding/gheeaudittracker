import { describe, expect, it } from "vitest";
import { backupDay, backupName, isBackupName, pgEnvFrom, restorePhrase, sortBackups, toDelete, withDatabase } from "@/lib/backup/files";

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

  it("takes only our own file names, and asks for the backup's date to confirm a restore", () => {
    expect(isBackupName("ghee-2026-12-17-090500.dump")).toBe(true);
    expect(isBackupName("../ghee-2026-12-17-090500.dump")).toBe(false);
    expect(isBackupName("ghee-2026-12-17-090500.dump.part")).toBe(false);
    expect(restorePhrase("ghee-2026-12-17-090500.dump")).toBe("RESTORE 2026-12-17");
  });

  it("points the same connection at another database", () => {
    expect(withDatabase("postgresql://ghee:p%40ss@localhost:5433/ghee?schema=public", "spare")).toBe("postgresql://ghee:p%40ss@localhost:5433/spare?schema=public");
  });
});
