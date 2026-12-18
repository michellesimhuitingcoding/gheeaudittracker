-- A bill for admin work on a company that has changed auditor or is closing: no job is open for it,
-- so the bill belongs to the company itself.
ALTER TABLE "TimeBilling" ADD COLUMN "clientId" TEXT;

CREATE INDEX "TimeBilling_clientId_upTo_idx" ON "TimeBilling"("clientId", "upTo");

ALTER TABLE "TimeBilling" ADD CONSTRAINT "TimeBilling_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
