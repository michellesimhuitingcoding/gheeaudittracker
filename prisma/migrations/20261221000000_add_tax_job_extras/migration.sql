-- Additive only: tax job documents received, budget, timesheet lock and frozen timecost,
-- and a tax-job link on notifications.
ALTER TABLE "TaxJob"
  ADD COLUMN "docsReceivedAt" TIMESTAMP(3),
  ADD COLUMN "docsReceivedById" TEXT,
  ADD COLUMN "budgetHours" DECIMAL(8,2),
  ADD COLUMN "budgetCost" DECIMAL(12,2),
  ADD COLUMN "timesheetLock" "TimesheetLock" NOT NULL DEFAULT 'OPEN',
  ADD COLUMN "timesheetReviewedById" TEXT,
  ADD COLUMN "timesheetReviewedAt" TIMESTAMP(3),
  ADD COLUMN "timesheetBilledById" TEXT,
  ADD COLUMN "timesheetBilledAt" TIMESTAMP(3),
  ADD COLUMN "frozenHours" DECIMAL(8,2),
  ADD COLUMN "frozenCost" DECIMAL(12,2),
  ADD COLUMN "frozenUnratedHours" DECIMAL(8,2);

ALTER TABLE "Notification" ADD COLUMN "taxJobId" TEXT;

CREATE INDEX "Notification_taxJobId_kind_closedAt_idx" ON "Notification"("taxJobId", "kind", "closedAt");

ALTER TABLE "TaxJob" ADD CONSTRAINT "TaxJob_docsReceivedById_fkey" FOREIGN KEY ("docsReceivedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TaxJob" ADD CONSTRAINT "TaxJob_timesheetReviewedById_fkey" FOREIGN KEY ("timesheetReviewedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TaxJob" ADD CONSTRAINT "TaxJob_timesheetBilledById_fkey" FOREIGN KEY ("timesheetBilledById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_taxJobId_fkey" FOREIGN KEY ("taxJobId") REFERENCES "TaxJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
