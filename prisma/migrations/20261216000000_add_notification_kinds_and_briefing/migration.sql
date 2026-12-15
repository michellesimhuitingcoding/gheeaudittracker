-- New notification kinds (additive; no existing value or row changes).
ALTER TYPE "NotificationKind" ADD VALUE 'DOCS_RECEIVED';
ALTER TYPE "NotificationKind" ADD VALUE 'JOB_ASSIGNED';
ALTER TYPE "NotificationKind" ADD VALUE 'MANAGER_REVIEW';
ALTER TYPE "NotificationKind" ADD VALUE 'PARTNER_REVIEW';
ALTER TYPE "NotificationKind" ADD VALUE 'AWAY_CONFLICT';

-- When a popup was first shown, and when the Morning Briefing was last dismissed.
ALTER TABLE "Notification" ADD COLUMN "shownAt" TIMESTAMP(3);
ALTER TABLE "Staff" ADD COLUMN "briefingSeenOn" DATE;

CREATE INDEX "Notification_recipientId_shownAt_idx" ON "Notification"("recipientId", "shownAt");
