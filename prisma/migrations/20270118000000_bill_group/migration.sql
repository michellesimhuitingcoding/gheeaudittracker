-- AlterTable
ALTER TABLE "TimeBilling" ADD COLUMN     "groupId" TEXT;

-- CreateIndex
CREATE INDEX "TimeBilling_groupId_idx" ON "TimeBilling"("groupId");
