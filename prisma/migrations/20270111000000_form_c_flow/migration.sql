ALTER TYPE "TaxStage" ADD VALUE 'FINALISATION' BEFORE 'CLIENT_OK';

-- A Form C now starts at drafting; documents received is a card on the job, not a step.
UPDATE "TaxJob" SET "stage" = 'PREPARING' WHERE "form" = 'FORM_C' AND "stage" = 'DOCS_IN';

ALTER TABLE "TimeBilling" ALTER COLUMN "jobId" DROP NOT NULL;
ALTER TABLE "TimeBilling" ADD COLUMN "taxJobId" TEXT;
CREATE INDEX "TimeBilling_taxJobId_upTo_idx" ON "TimeBilling"("taxJobId", "upTo");
ALTER TABLE "TimeBilling" ADD CONSTRAINT "TimeBilling_taxJobId_fkey" FOREIGN KEY ("taxJobId") REFERENCES "TaxJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InternalNote" ADD COLUMN "taxJobId" TEXT;
ALTER TABLE "InternalNote" ADD CONSTRAINT "InternalNote_taxJobId_fkey" FOREIGN KEY ("taxJobId") REFERENCES "TaxJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The Manager locks and unlocks the time, and sends Admin the figure to bill.
ALTER TABLE "AuditJob" ADD COLUMN "timeLockedTo" DATE;
ALTER TABLE "TaxJob" ADD COLUMN "timeLockedTo" DATE;
ALTER TABLE "TimeBilling" ADD COLUMN "amount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "TimeBilling" ALTER COLUMN "amount" DROP DEFAULT;
