import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { notifyAwayStarted } from "@/lib/notifications/service";
import { isoDate, todayDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { awaySchema } from "./schema";
import { type AwayDates, availability } from "./status";

const CLEARED: AwayDates = { unavailableFrom: null, unavailableTo: null, unavailableReason: null };

const snapshot = (dates: AwayDates) => ({
  unavailableFrom: dates.unavailableFrom ? isoDate(dates.unavailableFrom) : null,
  unavailableTo: dates.unavailableTo ? isoDate(dates.unavailableTo) : null,
  unavailableReason: dates.unavailableReason,
});

async function save(actorId: string, id: string, next: AwayDates): Promise<FormState> {
  return db.$transaction(async (tx) => {
    const before = await tx.staff.findUnique({
      where: { id },
      select: { active: true, name: true, unavailableFrom: true, unavailableTo: true, unavailableReason: true },
    });
    if (!before) return { ok: false, error: "Staff member not found." };
    if (!before.active) return { ok: false, error: "This staff member is inactive." };

    const from = snapshot(before);
    const to = snapshot(next);
    const changed = (Object.keys(to) as (keyof typeof to)[]).filter((field) => from[field] !== to[field]);
    if (changed.length === 0) return { ok: true, message: "No change." };

    await tx.staff.update({ where: { id }, data: next });
    await recordAudit(tx, {
      action: next.unavailableFrom ? "STAFF_AWAY_SET" : "STAFF_AWAY_CLEARED",
      actorId,
      entityType: "Staff",
      entityId: id,
      changes: Object.fromEntries(changed.map((field) => [field, { from: from[field], to: to[field] }])),
    });
    if (next.unavailableFrom) {
      const { period } = availability(next);
      if (period) await notifyAwayStarted(tx, actorId, { id, name: before.name }, period);
    }
    return { ok: true, message: next.unavailableFrom ? "Away dates saved." : "Away dates cleared." };
  });
}

export async function setStaffAway(actorId: string, id: string, input: unknown, now = new Date()): Promise<FormState> {
  const parsed = awaySchema(todayDate(now)).safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { from, to, reason } = parsed.data;
  return save(actorId, id, { unavailableFrom: from, unavailableTo: to, unavailableReason: reason });
}

export function clearStaffAway(actorId: string, id: string): Promise<FormState> {
  return save(actorId, id, CLEARED);
}
