// Prepares the 10-staff pilot on a SANDBOX database that already holds the fictional firm (see sandbox-seed.seed.ts).
// Gives each pilot account a new random password, written to PILOT_PASSWORD_FILE (keep that file private, outside the repository),
// and switches off the other fictional staff so only the pilot team (plus the Master Admin) can sign in. Fictional data only.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { describe, it } from "vitest";

const url = process.env.SEED_DATABASE_URL;
const out = process.env.PILOT_PASSWORD_FILE;
if (!url || !out) throw new Error("Set SEED_DATABASE_URL (sandbox database) and PILOT_PASSWORD_FILE (private path).");
process.env.DATABASE_URL = url;
if (/prod|live/i.test(url)) throw new Error("Refusing to touch a database whose name looks live.");

const PILOT = ["partner", "manager", "manager2", "senior_1", "senior_2", "junior_1", "junior_2", "audit_administrative", "admin", "account_assistant"] as const;

describe("prepare pilot accounts", () => {
  it("sets passwords, switches off other staff and reports portfolios", async () => {
    const { db } = await import("@/lib/db");
    const lines = ["Pilot account,Name,Role,Email,Password,Companies as Manager,Companies as person in charge,Companies assisting,Open audit jobs,Open tax jobs"];
    for (const key of PILOT) {
      const email = `${key}@walk.test`;
      const staff = await db.staff.findUniqueOrThrow({ where: { email } });
      const password = randomBytes(9).toString("base64url");
      await db.staff.update({ where: { id: staff.id }, data: { passwordHash: await bcrypt.hash(password, 12), failedLogins: 0, lockedAt: null, active: true } });
      const active = { status: "ACTIVE" as const };
      const [mgr, pic, assist, aj, tj] = await Promise.all([
        db.client.count({ where: { ...active, managerId: staff.id } }),
        db.client.count({ where: { ...active, seniorId: staff.id } }),
        db.client.count({ where: { ...active, assignedStaff: { some: { staffId: staff.id } } } }),
        db.auditJob.count({ where: { archivedAt: null, OR: [{ client: { managerId: staff.id } }, { client: { seniorId: staff.id } }, { client: { assignedStaff: { some: { staffId: staff.id } } } }] } }),
        db.taxJob.count({ where: { stage: { not: "DONE" }, OR: [{ client: { managerId: staff.id } }, { client: { seniorId: staff.id } }, { client: { assignedStaff: { some: { staffId: staff.id } } } }] } }),
      ]);
      lines.push([`P${String(PILOT.indexOf(key) + 1).padStart(2, "0")}`, staff.name, staff.role, email, password, mgr, pic, assist, aj, tj].join(","));
    }
    const keep = [...PILOT.map((k) => `${k}@walk.test`), "master_admin@walk.test"];
    const off = await db.staff.updateMany({ where: { email: { notIn: keep }, active: true }, data: { active: false } });
    writeFileSync(out, lines.join("\n") + "\n", { mode: 0o600 });
  });
});
