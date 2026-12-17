-- CreateTable
CREATE TABLE "TaxDocument" (
    "id" TEXT NOT NULL,
    "taxJobId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "receivedOn" DATE NOT NULL,
    "receivedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,

    CONSTRAINT "TaxDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TaxDocument_taxJobId_idx" ON "TaxDocument"("taxJobId");

-- AddForeignKey
ALTER TABLE "TaxDocument" ADD CONSTRAINT "TaxDocument_taxJobId_fkey" FOREIGN KEY ("taxJobId") REFERENCES "TaxJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxDocument" ADD CONSTRAINT "TaxDocument_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxDocument" ADD CONSTRAINT "TaxDocument_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

