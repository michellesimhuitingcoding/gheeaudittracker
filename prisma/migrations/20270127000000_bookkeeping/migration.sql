-- Who handles a company's outsourced bookkeeping, and the bills agreed by quotation.
ALTER TABLE "Client" ADD COLUMN "bookkeeperName" TEXT, ADD COLUMN "bookkeeperPhone" TEXT;

CREATE TABLE "BookkeepingBill" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "billedOn" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "invoiceNo" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookkeepingBill_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BookkeepingBill_clientId_billedOn_idx" ON "BookkeepingBill"("clientId", "billedOn");

ALTER TABLE "BookkeepingBill" ADD CONSTRAINT "BookkeepingBill_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BookkeepingBill" ADD CONSTRAINT "BookkeepingBill_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
