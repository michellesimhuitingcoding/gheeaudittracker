-- Enterprise tax jobs end like an audit: send for printing, bill, then client sign and despatch.
ALTER TYPE "TaxStage" ADD VALUE 'PRINTING' AFTER 'FILED';
ALTER TYPE "TaxStage" ADD VALUE 'BILL' AFTER 'PRINTING';
ALTER TYPE "TaxStage" ADD VALUE 'DESPATCH' AFTER 'BILL';

-- AlterTable: the dates printed and billed, and who confirmed the despatch.
ALTER TABLE "TaxJob" ADD COLUMN "printedAt" DATE,
ADD COLUMN "billedAt" DATE,
ADD COLUMN "despatchedAt" DATE,
ADD COLUMN "despatchedById" TEXT;

-- AddForeignKey
ALTER TABLE "TaxJob" ADD CONSTRAINT "TaxJob_despatchedById_fkey" FOREIGN KEY ("despatchedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
