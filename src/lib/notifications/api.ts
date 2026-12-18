import { getServerSession } from "next-auth";
import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { markShown, openCounts, unreadPopups } from "@/lib/notifications/service";
import { getSettings } from "@/lib/settings/service";
import { openResetRequestCount } from "@/lib/password-reset/service";
import { todayInMyt } from "@/lib/format";
import { timesheetPopupDue } from "@/lib/timesheet/popup-time";
import { missingTimesheetDays } from "@/lib/timesheet/reminder";

// The signed-in, active staff member for an API call, or null.
export async function apiStaff() {
  const session = await getServerSession(authOptions);
  if (!session?.staffId) return null;
  return db.staff.findFirst({ where: { id: session.staffId, active: true }, select: { id: true, role: true } });
}

// What the bell and popups need: open counts and notifications not yet shown.
export async function unreadPayload(viewer: { id: string; role: Role }, now = new Date()) {
  const [counts, resets, items, popups, missing] = await Promise.all([
    openCounts(viewer.id),
    openResetRequestCount(viewer.role),
    unreadPopups(viewer.id),
    getSettings().then((settings) => settings.popups),
    missingTimesheetDays(viewer, now),
  ]);
  // The 4.30pm timesheet pop-up: the browser shows it once a day for each person, so it sends that key with it.
  const timesheet = { due: popups && timesheetPopupDue(now, missing), key: `${viewer.id}:${todayInMyt(now)}` };
  return { counts: { action: counts.ACTION_REQUIRED + resets, fyi: counts.FYI }, items, timesheet };
}

const shownSchema = z.object({ ids: z.array(z.string().min(1)).max(50) });

export async function markShownFromBody(viewerId: string, body: unknown): Promise<number | null> {
  const parsed = shownSchema.safeParse(body);
  return parsed.success ? markShown(viewerId, parsed.data.ids) : null;
}
