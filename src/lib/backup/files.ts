// Names and housekeeping for backup files. Pure, so it can be tested without a database.

export const KEEP_BACKUPS = 30;
// A backup older than this many days is shown as overdue.
export const STALE_DAYS = 2;

const PATTERN = /^ghee-(\d{4}-\d{2}-\d{2})-(\d{6})\.dump$/;

export const backupName = (day: string, time: string) => `ghee-${day}-${time.replaceAll(":", "")}.dump`;

export const backupDay = (name: string): string | null => PATTERN.exec(name)?.[1] ?? null;

// Our own backup files, newest first. Anything else in the folder is left alone.
export const sortBackups = (names: readonly string[]) => names.filter((name) => PATTERN.test(name)).sort().reverse();

export const toDelete = (names: readonly string[], keep = KEEP_BACKUPS) => sortBackups(names).slice(keep);

// pg_dump takes the password from the environment, so it never appears in a command line.
export function pgEnvFrom(databaseUrl: string): Record<string, string> {
  const url = new URL(databaseUrl);
  return {
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
  };
}
