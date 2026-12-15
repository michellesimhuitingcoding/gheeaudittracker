import { getServerSession } from "next-auth";
import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { markShown, openCounts, unreadPopups } from "@/lib/notifications/service";
import { openResetRequestCount } from "@/lib/password-reset/service";

// The signed-in, active staff member for an API call, or null.
export async function apiStaff() {
  const session = await getServerSession(authOptions);
  if (!session?.staffId) return null;
  return db.staff.findFirst({ where: { id: session.staffId, active: true }, select: { id: true, role: true } });
}

// What the bell and popups need: open counts and notifications not yet shown.
export async function unreadPayload(viewer: { id: string; role: Role }) {
  const [counts, resets, items] = await Promise.all([
    openCounts(viewer.id),
    openResetRequestCount(viewer.role),
    unreadPopups(viewer.id),
  ]);
  return { counts: { action: counts.ACTION_REQUIRED + resets, fyi: counts.FYI }, items };
}

const shownSchema = z.object({ ids: z.array(z.string().min(1)).max(50) });

export async function markShownFromBody(viewerId: string, body: unknown): Promise<number | null> {
  const parsed = shownSchema.safeParse(body);
  return parsed.success ? markShown(viewerId, parsed.data.ids) : null;
}
