-- Reminders for tax due dates and pre-audit deadlines.
ALTER TYPE "NotificationKind" ADD VALUE 'DEADLINE_WEEK';
ALTER TYPE "NotificationKind" ADD VALUE 'DEADLINE_DAY';
ALTER TYPE "NotificationKind" ADD VALUE 'DEADLINE_OVERDUE';
