import { NotificationCenter } from "@/components/notification-center";
import { requireStaff } from "@/lib/current-staff";
import { openCounts } from "@/lib/notifications/service";
import { openResetRequestCount } from "@/lib/password-reset/service";

// The bell and popups. The server gives the starting count; the browser then
// keeps it up to date (see NotificationCenter).
export async function NotificationBell() {
  const viewer = await requireStaff();
  const [counts, resetRequests] = await Promise.all([openCounts(viewer.id), openResetRequestCount(viewer.role)]);
  return <NotificationCenter initial={{ action: counts.ACTION_REQUIRED + resetRequests, fyi: counts.FYI }} />;
}
