-- Additive only: a new table. No existing table or row is changed.
CREATE TABLE "HistoricalLodgement" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "lodgedOn" DATE NOT NULL,
    "ssmReference" TEXT NOT NULL,
    "evidence" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),
    CONSTRAINT "HistoricalLodgement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HistoricalLodgement_periodId_key" ON "HistoricalLodgement"("periodId");
CREATE INDEX "HistoricalLodgement_clientId_idx" ON "HistoricalLodgement"("clientId");
ALTER TABLE "HistoricalLodgement" ADD CONSTRAINT "HistoricalLodgement_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HistoricalLodgement" ADD CONSTRAINT "HistoricalLodgement_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "FinancialPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HistoricalLodgement" ADD CONSTRAINT "HistoricalLodgement_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
