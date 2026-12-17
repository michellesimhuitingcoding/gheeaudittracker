import { execFile } from "node:child_process";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { backupDay, backupName, pgEnvFrom, sortBackups, toDelete } from "@/lib/backup/files";
import { todayInMyt } from "@/lib/format";

const run = promisify(execFile);

export const backupDir = () => path.resolve(/* turbopackIgnore: true */ process.env.BACKUP_DIR || "backups");

// PG_DUMP_PATH if set; otherwise the newest PostgreSQL installed on Windows; otherwise the one on PATH.
async function pgDumpPath(): Promise<string> {
  if (process.env.PG_DUMP_PATH) return process.env.PG_DUMP_PATH;
  if (process.platform !== "win32") return "pg_dump";
  const root = path.join(process.env.ProgramFiles ?? "C:\\Program Files", "PostgreSQL");
  const versions = await readdir(/* turbopackIgnore: true */ root).catch(() => [] as string[]);
  const newest = versions.sort((a, b) => Number(b) - Number(a))[0];
  return newest ? path.join(root, newest, "bin", "pg_dump.exe") : "pg_dump";
}

export type Backup = { name: string; day: string; bytes: number };

export async function listBackups(): Promise<Backup[]> {
  const dir = backupDir();
  const names = await readdir(/* turbopackIgnore: true */ dir).catch(() => [] as string[]);
  return Promise.all(
    sortBackups(names).map(async (name) => ({
      name,
      day: backupDay(name)!,
      bytes: (await stat(/* turbopackIgnore: true */ path.join(dir, name))).size,
    })),
  );
}

// Writes a full copy of the database and keeps the newest ones. The file is only given its real name
// once it is complete, so a half-written backup is never counted.
export async function createBackup(now = new Date()): Promise<string> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const dir = backupDir();
  await mkdir(/* turbopackIgnore: true */ dir, { recursive: true });
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", timeStyle: "medium", hourCycle: "h23" }).format(now);
  const name = backupName(todayInMyt(now), time);
  const file = path.join(dir, name);
  const part = `${file}.part`;
  try {
    await run(await pgDumpPath(), ["--format=custom", "--no-password", `--file=${part}`], {
      env: { ...process.env, ...pgEnvFrom(url) },
      timeout: 10 * 60 * 1000,
    });
    await rename(part, file);
  } finally {
    await rm(part, { force: true });
  }
  for (const old of toDelete(await readdir(/* turbopackIgnore: true */ dir))) {
    await rm(path.join(dir, old), { force: true });
  }
  return name;
}

// One backup a day. Returns false when today's already exists.
export async function backupIfDue(now = new Date()): Promise<boolean> {
  const today = todayInMyt(now);
  if ((await listBackups()).some((backup) => backup.day === today)) return false;
  await createBackup(now);
  return true;
}
