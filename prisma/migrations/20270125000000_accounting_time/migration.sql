-- Accounting time for Audit Administrative, optionally for one company.
ALTER TYPE "TimesheetCategory" ADD VALUE 'ACCOUNTING';

ALTER TABLE "TimesheetEntry" ADD COLUMN "clientId" TEXT;

CREATE INDEX "TimesheetEntry_clientId_idx" ON "TimesheetEntry"("clientId");

ALTER TABLE "TimesheetEntry" ADD CONSTRAINT "TimesheetEntry_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
