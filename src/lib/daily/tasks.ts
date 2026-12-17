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
  return { raised, deactivated, formE, revisions };
}
