// Prepares the staff trial on an ISOLATED FICTIONAL database that already holds the sandbox firm (see sandbox-seed.seed.ts).
//  1. The 10 checklist accounts (T01 to T10) get the logins written on the checklist pack and a new random password.
//  2. The trial Master Admin is a separate account with its own random password.
//  3. Controlled extra accounts cover the other roles and the special cases (resignation, away, locked, separate Tax team, former Secretarial).
//     Resigned and locked accounts keep the state that the scenario tests; nothing is reactivated in a way that defeats it.
// Passwords are written to PILOT_PASSWORD_FILE (keep it private, outside the repository). Safe to run again: it only resets passwords.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { describe, it } from "vitest";

const url = process.env.SEED_DATABASE_URL;
const out = process.env.PILOT_PASSWORD_FILE;
if (!url || !out) throw new Error("Set SEED_DATABASE_URL (trial database) and PILOT_PASSWORD_FILE (private path).");
process.env.DATABASE_URL = url;
if (/prod|live/i.test(url)) throw new Error("Refusing to touch a database whose name looks live.");

// [checklist card, seed key, login on the checklist, purpose]
const CHECKLIST = [
  ["T01", "partner", "pilot.partner", "Partner"],
  ["T02", "manager", "pilot.manager.a", "Manager A"],
  ["T03", "manager2", "pilot.manager.b", "Manager B / Joint Manager"],
  ["T04", "senior_1", "pilot.senior", "Senior"],
  ["T05", "junior_1", "pilot.junior.a", "Junior 1 / PIC"],
  ["T06", "junior_2", "pilot.junior.b", "Junior 2 / Assistant"],
  ["T07", "audit_administrative", "pilot.auditadmin", "Audit Administrative"],
  ["T08", "audit_admin_assistant", "pilot.auditassistant", "Audit Admin Assistant"],
  ["T09", "admin", "pilot.admin", "Admin"],
  ["T10", "secretarial", "pilot.secretarial", "Secretarial"],
] as const;
// Controlled extra accounts: [seed key, new login, state to keep, purpose]
const CONTROLLED = [
  ["master_admin", "trial.master", "active", "Trial Master Admin (separate from any other Master Admin)"],
  ["senior_2", "ctl.senior2", "active", "Second Senior: PIC and assistant checks"],
  ["account_assistant", "ctl.accountassistant", "active", "Account Assistant role checks"],
  ["senior_manager", "ctl.seniormanager", "active", "Senior Manager scope and permission checks"],
  ["assistant_manager", "ctl.assistantmanager", "active", "Assistant Manager scope and permission checks"],
  ["partner2", "ctl.partner2", "active", "Partner Two: separate Tax team Partner"],
  ["secretarial_assistant", "ctl.secretarialassistant", "active", "Second active Secretarial role: every active Secretarial gets the notice"],
  ["spare_junior", "ctl.sparejunior", "active", "Spare Junior for handover receiver and removal tests"],
  ["away_junior", "ctl.awayjunior", "away", "On leave 28/12/2026 to 05/01/2027: Away and capacity checks"],
  ["leaver_senior", "ctl.leaversenior", "leaver", "Resigned: works until the last day 31/01/2027; handover and warnings"],
  ["locked_junior", "ctl.lockedjunior", "locked", "Locked after 5 wrong tries: only Master Admin unlocks"],
  ["inactive_junior", "ctl.inactivejunior", "inactive", "Switched off: cannot sign in, receives nothing"],
  ["audit_admin_assistant_unused", "", "skip", ""],
] as const;

const newPassword = () => randomBytes(12).toString("base64url");

describe("prepare trial accounts", () => {
  it("sets logins and passwords and keeps the special states", async () => {
    const { db } = await import("@/lib/db");
    const find = async (key: string, login: string) =>
      (await db.staff.findUnique({ where: { email: `${login}@walk.test` } })) ?? (await db.staff.findUnique({ where: { email: `${key}@walk.test` } }));
    const lines = ["Card,Name,Role,Login (email),Password,State,Purpose"];
    const keep = new Set<string>();
    for (const [card, key, login, purpose] of CHECKLIST) {
      const staff = await find(key, login);
      if (!staff) throw new Error(`Missing staff ${key}`);
      const password = newPassword();
      await db.staff.update({ where: { id: staff.id }, data: { email: `${login}@walk.test`, passwordHash: await bcrypt.hash(password, 12), failedLogins: 0, lockedAt: null, active: true, mustChangePassword: false } });
      keep.add(staff.id);
      lines.push([card, staff.name, staff.role, `${login}@walk.test`, password, "active", purpose].join(","));
    }
    for (const [key, login, state, purpose] of CONTROLLED) {
      if (state === "skip") continue;
      const staff = await find(key, login);
      if (!staff) throw new Error(`Missing staff ${key}`);
      const password = newPassword();
      const base = { email: `${login}@walk.test`, passwordHash: await bcrypt.hash(password, 12), mustChangePassword: false };
      const name = key === "master_admin" ? { name: "Trial Master Admin" } : {};
      if (state === "locked") await db.staff.update({ where: { id: staff.id }, data: { ...base, active: true, failedLogins: 5, lockedAt: staff.lockedAt ?? new Date("2026-12-20T04:00:00Z") } });
      else if (state === "inactive") await db.staff.update({ where: { id: staff.id }, data: { ...base, active: false, failedLogins: 0, lockedAt: null } });
      else await db.staff.update({ where: { id: staff.id }, data: { ...base, ...name, active: true, failedLogins: 0, lockedAt: null } });
      keep.add(staff.id);
      lines.push(["CTL", staff.name, staff.role, `${login}@walk.test`, password, state, purpose].join(","));
    }
    // A former Secretarial account (switched off): it must receive no Secretarial notice.
    const former = "ctl.secretarialformer@walk.test";
    const formerPassword = newPassword();
    const row = await db.staff.upsert({
      where: { email: former },
      update: { active: false, passwordHash: await bcrypt.hash(formerPassword, 12) },
      create: { staffId: "CTL-SECF", name: "Secretarial Former", email: former, role: "SECRETARIAL", active: false, passwordHash: await bcrypt.hash(formerPassword, 12) },
    });
    keep.add(row.id);
    lines.push(["CTL", row.name, row.role, former, formerPassword, "inactive", "Former Secretarial: no notice may reach this account"].join(","));
    // Any other fictional staff stay switched off.
    await db.staff.updateMany({ where: { id: { notIn: [...keep] }, active: true }, data: { active: false } });
    writeFileSync(out, lines.join("\n") + "\n", { mode: 0o600 });
  });
});
