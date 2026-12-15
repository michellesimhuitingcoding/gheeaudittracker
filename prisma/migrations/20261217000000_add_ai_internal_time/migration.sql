-- Additive only: a new timesheet category (Admin & Internal Ops, not charged to a job)
-- and an "AI-assisted" flag on each entry. Nothing is removed or rewritten.
ALTER TYPE "TimesheetCategory" ADD VALUE 'INTERNAL_AI_OPS';

ALTER TABLE "TimesheetEntry" ADD COLUMN "aiAssisted" BOOLEAN NOT NULL DEFAULT false;
