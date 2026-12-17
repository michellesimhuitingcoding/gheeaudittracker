-- New timesheet categories and notification kinds.
ALTER TYPE "TimesheetCategory" ADD VALUE 'STOCK_COUNT' AFTER 'OT';
ALTER TYPE "TimesheetCategory" ADD VALUE 'CASH_COUNT' AFTER 'STOCK_COUNT';
ALTER TYPE "TimesheetCategory" ADD VALUE 'PPE_SIGHTING' AFTER 'CASH_COUNT';
ALTER TYPE "NotificationKind" ADD VALUE 'EXTENSION_REQUESTED';
ALTER TYPE "NotificationKind" ADD VALUE 'EXTENSION_DECIDED';

-- Which counts each client needs.
ALTER TABLE "Client" ADD COLUMN "needsStockCount" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Client" ADD COLUMN "needsCashCount" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Client" ADD COLUMN "needsPpeSighting" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "SsmKind" AS ENUM ('ANNUAL_RETURN', 'FINANCIAL_STATEMENTS');
CREATE TYPE "CountKind" AS ENUM ('STOCK', 'CASH', 'PPE');

-- CreateTable
CREATE TABLE "SsmExtension" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "kind" "SsmKind" NOT NULL,
    "forDate" DATE NOT NULL,
    "newDue" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SsmExtension_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreAuditExtension" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "requestedDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved" BOOLEAN,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "PreAuditExtension_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditCount" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "kind" "CountKind" NOT NULL,
    "countedOn" DATE NOT NULL,
    "doneById" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditCount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SsmExtension_clientId_kind_forDate_key" ON "SsmExtension"("clientId", "kind", "forDate");

-- CreateIndex
CREATE INDEX "PreAuditExtension_jobId_idx" ON "PreAuditExtension"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "AuditCount_jobId_kind_key" ON "AuditCount"("jobId", "kind");

-- AddForeignKey
ALTER TABLE "SsmExtension" ADD CONSTRAINT "SsmExtension_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreAuditExtension" ADD CONSTRAINT "PreAuditExtension_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "AuditJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreAuditExtension" ADD CONSTRAINT "PreAuditExtension_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreAuditExtension" ADD CONSTRAINT "PreAuditExtension_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditCount" ADD CONSTRAINT "AuditCount_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "AuditJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditCount" ADD CONSTRAINT "AuditCount_doneById_fkey" FOREIGN KEY ("doneById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

