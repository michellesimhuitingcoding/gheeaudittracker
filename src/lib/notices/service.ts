import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatDate, todayDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// A notice stays up for at most this many days.
export const NOTICE_MAX_DAYS = 90;
export const NOTICE_MAX_LENGTH = 300;

// Only the Master Admin posts or removes notices.
export const canPostNotices = (role: Role): boolean => role === "MASTER_ADMIN";

const day = (value: Date) => value.toISOString().slice(0, 10);

const schema = z.object({
  text: z.string({ error: "Write the notice." }).trim().min(1, "Write the notice.").max(NOTICE_MAX_LENGTH, `Keep it under ${NOTICE_MAX_LENGTH} characters.`),
  endsOn: z
    .string({ error: "Choose the last day it is shown." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the last day it is shown." })
    .refine((value) => !Number.isNaN(Date.parse(value)) && day(new Date(value)) === value, { error: "Choose the last day it is shown." }),
});

export async function postNotice(actor: Actor, input: unknown, now = new Date()): Promise<Result> {
  if (!canPostNotices(actor.role)) return { ok: false, error: "Only the Master Admin can post a notice." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const today = todayDate(now);
  const endsOn = new Date(`${parsed.data.endsOn}T00:00:00Z`);
  if (endsOn.getTime() < today.getTime()) return { ok: false, fieldErrors: { endsOn: ["The last day cannot be in the past."] } };
  if (endsOn.getTime() > today.getTime() + NOTICE_MAX_DAYS * 86_400_000) return { ok: false, fieldErrors: { endsOn: [`A notice can stay up for up to ${NOTICE_MAX_DAYS} days.`] } };

  return db.$transaction(async (tx) => {
    const notice = await tx.notice.create({ data: { text: parsed.data.text, endsOn, postedById: actor.id } });
    await recordAudit(tx, { action: "NOTICE_POSTED", actorId: actor.id, entityType: "Notice", entityId: notice.id, changes: { text: notice.text, shownUntil: formatDate(endsOn) } });
    return { ok: true, message: "Notice posted." };
  });
}

export async function removeNotice(actor: Actor, noticeId: string): Promise<Result> {
  if (!canPostNotices(actor.role)) return { ok: false, error: "Only the Master Admin can remove a notice." };
  return db.$transaction(async (tx) => {
    const notice = await tx.notice.findUnique({ where: { id: noticeId } });
    if (!notice || notice.removedAt) return { ok: false, error: "Notice not found." };
    await tx.notice.update({ where: { id: noticeId }, data: { removedAt: new Date(), removedById: actor.id } });
    await recordAudit(tx, { action: "NOTICE_REMOVED", actorId: actor.id, entityType: "Notice", entityId: noticeId, changes: { text: notice.text } });
    return { ok: true, message: "Notice removed." };
  });
}

export type ActiveNotice = { id: string; text: string; endsOn: Date; postedBy: string; read: boolean };

// The notices still up today. Staff are shown the ones they have not marked as read; the Master Admin sees all.
export async function activeNotices(viewer: Actor, now = new Date()): Promise<ActiveNotice[]> {
  const rows = await db.notice.findMany({
    where: { removedAt: null, endsOn: { gte: todayDate(now) } },
    orderBy: { postedAt: "desc" },
    include: { postedBy: { select: { name: true } }, reads: { where: { staffId: viewer.id }, select: { staffId: true } } },
  });
  const all = rows.map((row) => ({ id: row.id, text: row.text, endsOn: row.endsOn, postedBy: row.postedBy.name, read: row.reads.length > 0 }));
  return canPostNotices(viewer.role) ? all : all.filter((row) => !row.read);
}

export async function markNoticeRead(viewerId: string, noticeId: string): Promise<void> {
  const notice = await db.notice.findUnique({ where: { id: noticeId }, select: { id: true } });
  if (!notice) return;
  await db.noticeRead.upsert({ where: { noticeId_staffId: { noticeId, staffId: viewerId } }, create: { noticeId, staffId: viewerId }, update: {} });
}
