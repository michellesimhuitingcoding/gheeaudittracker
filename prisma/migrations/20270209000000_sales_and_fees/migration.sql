-- Annual sales and agreed fees: append-only revisions with status, source, period and who. Additive; nothing existing changes.
-- CreateEnum
CREATE TYPE "SalesStatus" AS ENUM ('PRELIMINARY', 'MANAGER_CONFIRMED', 'FINALISED');

-- CreateEnum
CREATE TYPE "SalesSource" AS ENUM ('AUDITED_FS', 'UNAUDITED_FS', 'MANAGEMENT_ACCOUNTS', 'TRIAL_BALANCE', 'CLIENT_PROVIDED', 'IMPORTED', 'OTHER');

-- CreateEnum
CREATE TYPE "FeeService" AS ENUM ('AUDIT', 'TAX');

-- CreateEnum
CREATE TYPE "FeeStatus" AS ENUM ('PRELIMINARY', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "FeeSource" AS ENUM ('ENGAGEMENT_LETTER', 'FEE_AGREEMENT', 'PARTNER_INSTRUCTION', 'IMPORTED', 'OTHER');

-- CreateTable
CREATE TABLE "ClientSalesRevision" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "revisionNo" INTEGER NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" "SalesStatus" NOT NULL,
    "source" "SalesSource" NOT NULL,
    "sourceNote" TEXT,
    "reason" TEXT,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientSalesRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientFeeRevision" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "service" "FeeService" NOT NULL,
    "periodEnd" DATE NOT NULL,
    "revisionNo" INTEGER NOT NULL,
    "amount" DECIMAL(12,2),
    "notApplicable" BOOLEAN NOT NULL DEFAULT false,
    "status" "FeeStatus" NOT NULL,
    "source" "FeeSource" NOT NULL,
    "sourceNote" TEXT,
    "effectiveFrom" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "previousAmount" DECIMAL(12,2),
    "revisedById" TEXT NOT NULL,
    "revisedByRole" TEXT NOT NULL,
    "revisedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mpApprovedBy" TEXT,
    "mpApprovedOn" DATE,
    "mpApprovalNote" TEXT,

    CONSTRAINT "ClientFeeRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClientSalesRevision_clientId_periodEnd_idx" ON "ClientSalesRevision"("clientId", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "ClientSalesRevision_clientId_periodEnd_revisionNo_key" ON "ClientSalesRevision"("clientId", "periodEnd", "revisionNo");

-- CreateIndex
CREATE INDEX "ClientFeeRevision_clientId_service_periodEnd_idx" ON "ClientFeeRevision"("clientId", "service", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "ClientFeeRevision_clientId_service_periodEnd_revisionNo_key" ON "ClientFeeRevision"("clientId", "service", "periodEnd", "revisionNo");

-- AddForeignKey
ALTER TABLE "ClientSalesRevision" ADD CONSTRAINT "ClientSalesRevision_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientSalesRevision" ADD CONSTRAINT "ClientSalesRevision_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientFeeRevision" ADD CONSTRAINT "ClientFeeRevision_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientFeeRevision" ADD CONSTRAINT "ClientFeeRevision_revisedById_fkey" FOREIGN KEY ("revisedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

