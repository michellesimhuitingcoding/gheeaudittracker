import { raiseNoUpdateAlerts } from "@/lib/notifications/service";
import { deactivateLeavers } from "@/lib/resignation/service";

// Everything that happens once a day. Safe to run more than once: an open
// alert is not raised again and an inactive leaver is left alone.
export async function runDailyTasks() {
  const raised = await raiseNoUpdateAlerts();
  const deactivated = await deactivateLeavers();
  return { raised, deactivated };
}
