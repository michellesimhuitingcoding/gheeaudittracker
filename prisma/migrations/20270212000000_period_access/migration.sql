-- AlterEnum
ALTER TYPE "TeamOrigin" ADD VALUE 'HANDOVER';

-- AlterTable
ALTER TABLE "ClientAssignedStaff" ADD COLUMN     "retainedForPeriodId" TEXT;

-- CreateIndex
CREATE INDEX "ClientAssignedStaff_retainedForPeriodId_idx" ON "ClientAssignedStaff"("retainedForPeriodId");

-- AddForeignKey
ALTER TABLE "ClientAssignedStaff" ADD CONSTRAINT "ClientAssignedStaff_retainedForPeriodId_fkey" FOREIGN KEY ("retainedForPeriodId") REFERENCES "FinancialPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

