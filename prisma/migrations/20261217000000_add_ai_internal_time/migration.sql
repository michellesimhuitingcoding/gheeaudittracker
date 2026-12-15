-- Additive only: a new timesheet category (AI & Internal Ops, not charged to a job)
-- and an "AI-assisted" flag on each entry. Nothing is removed or rewritten.
ALTER TYPE "TimesheetCategory" ADD VALUE 'AI_INTERNAL';

ALTER TABLE "TimesheetEntry" ADD COLUMN "aiAssisted" BOOLEAN NOT NULL DEFAULT false;
