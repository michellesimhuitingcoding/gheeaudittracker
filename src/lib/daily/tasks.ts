import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { getSettings } from "@/lib/settings/service";
import { backupIfDue } from "@/lib/backup/service";
import { raiseDeadlineReminders } from "@/lib/notifications/deadlines";
import { raiseNoUpdateAlerts } from "@/lib/notifications/service";
import { raiseTaxQuietAlerts } from "@/lib/notifications/tax-quiet";
import { syncAllRetainedAccess } from "@/lib/periods/access";
import { runRollover } from "@/lib/planning/run";
import { deactivateLeavers } from "@/lib/resignation/service";
import { openDueFormEJobs, raiseRevisionReminders } from "@/lib/tax/service";

// Everything that happens once a day. Safe to run more than once: an open
// alert is not raised again and an inactive leaver is left alone, and
// a client's Form E job is opened only once.
export async function runDailyTasks() {
  const settings = await getSettings();
  // With "no reminders on weekends and public holidays" on, the next working day catches up.
  const today = todayInMyt();
  const resting =
    settings.skipNonWorkingDays &&
    ([0, 6].includes(new Date(`${today}T00:00:00Z`).getUTCDay()) ||
      (await db.publicHoliday.count({ where: { date: new Date(`${today}T00:00:00Z`) } })) > 0);
  const raised = resting
    ? 0
    : (await raiseNoUpdateAlerts(new Date(), settings)) +
      (await raiseTaxQuietAlerts(new Date(), settings)) +
      (await raiseDeadlineReminders(new Date(), settings));
  const deactivated = await deactivateLeavers();
  // Access kept for an older unfinished job ends when that job is finished or the person has left.
  const retained = await syncAllRetainedAccess().catch((error) => {
    process.emitWarning(`Retained access check failed. ${error}`);
    return 0;
  });
  const formE = await openDueFormEJobs();
  const revisions = await raiseRevisionReminders();
  // Automatic annual rollover. It does nothing unless the Master Admin has set a start date (switched off by default), it opens only what
  // is due and ready, and a failure never stops the rest of the day's tasks.
  const rollover = await runRollover({ startedById: null })
    .then((result) => (result.ok ? { opened: result.run.opened, held: result.run.held, failed: result.run.failed, stopped: result.run.stopped } : null))
    .catch((error) => {
      process.emitWarning(`Automatic rollover failed. ${error}`);
      return null;
    });
  // Last, and never stopping the rest: the office computer's daily copy of the database. A failed one
  // shows on the Master Admin's Backup page. Hosted deployments use their database's own backups.
  const backedUp = process.env.VERCEL || !settings.dailyBackup
    ? false
    : await backupIfDue().catch((error) => {
        process.emitWarning(`Backup failed. ${error}`);
        return false;
      });
  return { raised, deactivated, retained, formE, revisions, rollover, backedUp };
}
