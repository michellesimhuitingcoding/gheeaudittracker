-- Three stages after Finalisation: send for printing, bill, then client sign and despatch.
ALTER TYPE "AuditStage" ADD VALUE 'PRINTING';
ALTER TYPE "AuditStage" ADD VALUE 'BILL';
ALTER TYPE "AuditStage" ADD VALUE 'DESPATCH';

-- A one-time check on a report whose despatch has not been confirmed.
ALTER TYPE "NotificationKind" ADD VALUE 'DESPATCH_CHECK';

-- AlterTable: who confirmed the report was despatched, and when it went out.
ALTER TABLE "AuditJob" ADD COLUMN "despatchedAt" DATE,
ADD COLUMN "despatchedById" TEXT;

-- AddForeignKey
ALTER TABLE "AuditJob" ADD CONSTRAINT "AuditJob_despatchedById_fkey" FOREIGN KEY ("despatchedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
