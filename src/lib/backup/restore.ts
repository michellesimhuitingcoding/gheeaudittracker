import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { recordAudit } from "@/lib/audit";
import { backupDay, pgEnvFrom, restorePhrase, withDatabase } from "@/lib/backup/files";
import { backupDir, createBackup, listBackups, pgToolPath } from "@/lib/backup/service";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";

const run = promisify(execFile);
type Result = Exclude<FormState, null>;

// The tables whose row counts say whether a backup holds what people expect.
const COUNTED = [
  ["Staff", "staff"],
  ["Client", "clients"],
  ["AuditJob", "audit jobs"],
  ["TaxJob", "tax jobs"],
  ["FinancialPeriod", "financial periods"],
  ["PeriodTeam", "period team records"],
  ["ClientAssignedStaff", "team assignments"],
  ["JobPlan", "saved job plans"],
  ["HistoricalLodgement", "historical lodgements"],
  ["RolloverRun", "rollover runs"],
  ["RolloverItem", "rollover ledger entries"],
  ["TimesheetEntry", "timesheet entries"],
  ["AuditLog", "audit log entries"],
] as const;

type Inspection = { counts: string; migrations: string[] };

async function inspect(url: string): Promise<Inspection> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const parts: string[] = [];
    for (const [table, label] of COUNTED) {
      const { rows } = await client.query(`SELECT count(*)::int AS n FROM "${table}"`);
      parts.push(`${rows[0].n} ${label}`);
    }
    const { rows } = await client.query(`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name`);
    return { counts: parts.join(", "), migrations: rows.map((row) => String(row.migration_name)) };
  } finally {
    await client.end();
  }
}

// Only a file the backup page lists, never a path someone typed.
async function backupFile(name: unknown) {
  const found = (await listBackups()).find((backup) => backup.name === name);
  return found ?? null;
}

const fileIn = async (name: string) => path.join(backupDir(), name);

type Tested = { ok: true; backup: Inspection; current: Inspection; sameVersion: boolean } | { ok: false; error: string };

// Loads the backup into a spare database, reads it, and throws the spare database away. The live data is not touched.
async function loadIntoSpare(name: string): Promise<Tested> {
  const url = process.env.DATABASE_URL;
  if (!url) return { ok: false, error: "DATABASE_URL is not set." };
  const spare = `ghee_restore_test_${randomBytes(4).toString("hex")}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  try {
    try {
      await admin.query(`CREATE DATABASE "${spare}"`);
    } catch (error) {
      if ((error as { code?: string }).code === "42501") {
        return { ok: false, error: "The database user cannot make a spare database for the test. In PostgreSQL run: ALTER ROLE ghee CREATEDB;" };
      }
      throw error;
    }
    try {
      await run(await pgToolPath("pg_restore"), [`--dbname=${spare}`, "--no-owner", "--no-password", "--exit-on-error", await fileIn(name)], {
        env: { ...process.env, ...pgEnvFrom(withDatabase(url, spare)) },
        timeout: 10 * 60 * 1000,
      });
      const [backup, current] = await Promise.all([inspect(withDatabase(url, spare)), inspect(url)]);
      return { ok: true, backup, current, sameVersion: JSON.stringify(backup.migrations) === JSON.stringify(current.migrations) };
    } finally {
      await admin.query(`DROP DATABASE IF EXISTS "${spare}" WITH (FORCE)`);
    }
  } finally {
    await admin.end();
  }
}

const VERSION_WARNING = "This backup was made by a different version of Ghee Space (its database layout differs from the app's now), so it cannot be restored here.";

export async function testRestore(actor: { id: string }, name: unknown): Promise<Result> {
  const file = await backupFile(name);
  if (!file) return { ok: false, error: "That backup file was not found." };
  let tested: Tested;
  try {
    tested = await loadIntoSpare(file.name);
  } catch (error) {
    process.emitWarning(`Test restore failed. ${error}`);
    return { ok: false, error: "The test restore failed, so this backup may be damaged. Try an earlier one." };
  }
  if (!tested.ok) return tested;
  await recordAudit(db, { action: "BACKUP_RESTORE_TESTED", actorId: actor.id, entityType: "Backup", entityId: file.name });
  return {
    ok: true,
    message: `Test restore passed. The backup of ${file.day} holds ${tested.backup.counts}. Live now: ${tested.current.counts}. ${tested.sameVersion ? "It matches this version of the app, so it can be restored." : VERSION_WARNING} Nothing live was changed.`,
  };
}

let restoring = false;

// Puts a backup back over the live data, all or nothing: the whole restore is one transaction, so a failure
// leaves the data as it was. The current data is saved first, and the restore goes in the audit log.
export async function restoreBackup(actor: { id: string; name: string }, name: unknown, typed: unknown): Promise<Result> {
  const file = await backupFile(name);
  if (!file) return { ok: false, error: "That backup file was not found." };
  if (typeof typed !== "string" || typed.trim() !== restorePhrase(file.name)) {
    return { ok: false, error: `To confirm, type exactly: ${restorePhrase(file.name)}` };
  }
  const url = process.env.DATABASE_URL;
  if (!url) return { ok: false, error: "DATABASE_URL is not set." };
  if (restoring) return { ok: false, error: "A restore is already running." };
  restoring = true;
  try {
    const tested = await loadIntoSpare(file.name).catch((error) => {
      process.emitWarning(`Restore check failed. ${error}`);
      return null;
    });
    if (!tested) return { ok: false, error: "The backup could not be read, so nothing was restored. Try an earlier one." };
    if (!tested.ok) return tested;
    if (!tested.sameVersion) return { ok: false, error: VERSION_WARNING };

    const safety = await createBackup();
    try {
      await run(
        await pgToolPath("pg_restore"),
        [`--dbname=${pgEnvFrom(url).PGDATABASE}`, "--clean", "--if-exists", "--single-transaction", "--no-owner", "--no-password", "--exit-on-error", await fileIn(file.name)],
        { env: { ...process.env, ...pgEnvFrom(url) }, timeout: 10 * 60 * 1000 },
      );
    } catch (error) {
      process.emitWarning(`Restore failed. ${error}`);
      return { ok: false, error: `The restore failed and nothing was changed. The data from just before is also saved as ${safety}.` };
    }
    // The staff member who restored may not exist in an older backup, so the entry names them in words.
    await recordAudit(db, {
      action: "BACKUP_RESTORED",
      entityType: "Backup",
      entityId: file.name,
      detail: `Restored by ${actor.name} from the backup of ${backupDay(file.name)}. Data before it saved as ${safety}.`,
    }).catch((error) => process.emitWarning(`Could not write the restore to the audit log. ${error}`));
    return {
      ok: true,
      message: `Restored from the backup of ${file.day}. Anything entered after that is no longer in the app; it is saved in ${safety}. Staff stay signed in, except anyone who is not in that backup. Restart Ghee Space once so every screen is fresh.`,
    };
  } finally {
    restoring = false;
  }
}
