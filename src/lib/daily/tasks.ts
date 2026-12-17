import { backupIfDue } from "@/lib/backup/service";
import { raiseTaxDespatchChecks } from "@/lib/jobs/despatch";
import { raiseDeadlineReminders } from "@/lib/notifications/deadlines";
import { raiseNoUpdateAlerts } from "@/lib/notifications/service";
import { raiseTaxQuietAlerts } from "@/lib/notifications/tax-quiet";
import { deactivateLeavers } from "@/lib/resignation/service";
import { openDueFormEJobs, raiseRevisionReminders } from "@/lib/tax/service";

// Everything that happens once a day. Safe to run more than once: an open
// alert is not raised again and an inactive leaver is left alone, and
// a client's Form E job is opened only once.
export async function runDailyTasks() {
  const raised = (await raiseNoUpdateAlerts()) + (await raiseTaxQuietAlerts()) + (await raiseTaxDespatchChecks()) + (await raiseDeadlineReminders());
  const deactivated = await deactivateLeavers();
  const formE = await openDueFormEJobs();
  const revisions = await raiseRevisionReminders();
  // Last, and never stopping the rest: the office computer's daily copy of the database. A failed one
  // shows on the Master Admin's Backup page. Hosted deployments use their database's own backups.
  const backedUp = process.env.VERCEL
    ? false
    : await backupIfDue().catch((error) => {
        process.emitWarning(`Backup failed. ${error}`);
        return false;
      });
  return { raised, deactivated, formE, revisions, backedUp };
}
