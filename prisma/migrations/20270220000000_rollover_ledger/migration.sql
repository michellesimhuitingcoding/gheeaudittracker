-- CreateEnum
CREATE TYPE "JobPlanStatus" AS ENUM ('DRAFT', 'READY', 'ACTIVATED');

-- CreateEnum
CREATE TYPE "RolloverRunStatus" AS ENUM ('RUNNING', 'COMPLETED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "RolloverOutcome" AS ENUM ('OPENED', 'HELD', 'ALREADY_OPEN', 'SUPPRESSED', 'FAILED');

-- AlterTable
ALTER TABLE "JobPlan" ADD COLUMN     "activatedAt" TIMESTAMP(3),
ADD COLUMN     "activatedRunId" TEXT,
ADD COLUMN     "status" "JobPlanStatus" NOT NULL DEFAULT 'READY';

-- CreateTable
CREATE TABLE "RolloverRun" (
    "id" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "leaseUntil" TIMESTAMP(3) NOT NULL,
    "status" "RolloverRunStatus" NOT NULL DEFAULT 'RUNNING',
    "forDay" DATE NOT NULL,
    "startedById" TEXT,
    "recoveredRunId" TEXT,
    "opened" INTEGER NOT NULL DEFAULT 0,
    "held" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RolloverRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolloverItem" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "service" TEXT NOT NULL,
    "outcome" "RolloverOutcome" NOT NULL,
    "reason" TEXT,
    "planId" TEXT,
    "jobId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "runId" TEXT NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RolloverItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RolloverRun_status_leaseUntil_idx" ON "RolloverRun"("status", "leaseUntil");

-- CreateIndex
CREATE INDEX "RolloverItem_outcome_idx" ON "RolloverItem"("outcome");

-- CreateIndex
CREATE INDEX "RolloverItem_runId_idx" ON "RolloverItem"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "RolloverItem_clientId_periodEnd_service_key" ON "RolloverItem"("clientId", "periodEnd", "service");

-- AddForeignKey
ALTER TABLE "RolloverItem" ADD CONSTRAINT "RolloverItem_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolloverItem" ADD CONSTRAINT "RolloverItem_runId_fkey" FOREIGN KEY ("runId") REFERENCES "RolloverRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

