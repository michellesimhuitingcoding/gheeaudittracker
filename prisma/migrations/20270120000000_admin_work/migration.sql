-- AlterTable
ALTER TABLE "TimesheetEntry" ADD COLUMN     "clientId" TEXT;

-- AlterTable
ALTER TABLE "TimeBilling" ADD COLUMN     "clientId" TEXT;

-- CreateIndex
CREATE INDEX "TimesheetEntry_clientId_idx" ON "TimesheetEntry"("clientId");

-- CreateIndex
CREATE INDEX "TimeBilling_clientId_upTo_idx" ON "TimeBilling"("clientId", "upTo");

-- AddForeignKey
ALTER TABLE "TimesheetEntry" ADD CONSTRAINT "TimesheetEntry_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeBilling" ADD CONSTRAINT "TimeBilling_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
