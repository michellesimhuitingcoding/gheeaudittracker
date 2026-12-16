-- Additive only: tax jobs, Form E client fields, the Association client type and a
-- tax-job link on timesheet entries. The old prepareFormEA column is kept (unused).

-- New client type
ALTER TYPE "EntityType" ADD VALUE 'ASSOCIATION';

-- New enums
CREATE TYPE "TaxForm" AS ENUM (
    'FORM_C', 'FORM_PT', 'FORM_B', 'FORM_BE', 'FORM_M', 'FORM_P', 'FORM_TA', 'FORM_TC', 'FORM_TF', 'FORM_TP',
    'FORM_E', 'FORM_EA', 'CP58', 'CP22', 'CP22A', 'CP21',
    'CP204', 'CP204A', 'CP500',
    'CP37', 'CP37A', 'CP37D',
    'FORM_Q', 'FORM_N',
    'OTHER'
);
CREATE TYPE "TaxStage" AS ENUM ('DOCS_IN', 'PREPARING', 'MANAGER_REVIEW', 'PARTNER_REVIEW', 'CLIENT_OK', 'FILED', 'DONE');
CREATE TYPE "TaxEaStatus" AS ENUM ('NOT_YET', 'RECEIVED', 'PREPARED_BY_US');
CREATE TYPE "HasEmployees" AS ENUM ('YES', 'NO', 'NOT_CHECKED');
CREATE TYPE "FormEService" AS ENUM ('OURS', 'CLIENT');

-- Form E fields on the client; existing "prepare Form EA" ticks become "Ours"
ALTER TABLE "Client" ADD COLUMN "hasEmployees" "HasEmployees" NOT NULL DEFAULT 'NOT_CHECKED';
ALTER TABLE "Client" ADD COLUMN "formEService" "FormEService";
ALTER TABLE "Client" ADD COLUMN "employerENo" TEXT;
UPDATE "Client" SET "formEService" = 'OURS', "hasEmployees" = 'YES' WHERE "prepareFormEA" = true;

-- Tax jobs
CREATE TABLE "TaxJob" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "form" "TaxForm" NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "periodEnd" DATE NOT NULL,
    "noticeDate" DATE,
    "stage" "TaxStage" NOT NULL DEFAULT 'DOCS_IN',
    "calculatedDueDate" DATE,
    "dueDate" DATE,
    "dueDateReason" TEXT,
    "dueDateEditedById" TEXT,
    "dueDateEditedAt" TIMESTAMP(3),
    "eaStatus" "TaxEaStatus",
    "hasRentalIncome" BOOLEAN NOT NULL DEFAULT false,
    "rentalStatementDone" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxJob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TaxStageChange" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "fromStage" "TaxStage",
    "toStage" "TaxStage" NOT NULL,
    "byId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "progressNote" TEXT NOT NULL,
    "hours" DECIMAL(6,2) NOT NULL,
    "nextAction" TEXT NOT NULL,
    "reviewNote" TEXT,

    CONSTRAINT "TaxStageChange_pkey" PRIMARY KEY ("id")
);

-- Timesheet entries can be charged to a tax job instead of an audit job
ALTER TABLE "TimesheetEntry" ADD COLUMN "taxJobId" TEXT;

CREATE UNIQUE INDEX "TaxJob_clientId_form_periodEnd_title_key" ON "TaxJob"("clientId", "form", "periodEnd", "title");
CREATE INDEX "TaxJob_stage_idx" ON "TaxJob"("stage");
CREATE INDEX "TaxJob_dueDate_idx" ON "TaxJob"("dueDate");
CREATE INDEX "TaxStageChange_jobId_at_idx" ON "TaxStageChange"("jobId", "at");
CREATE INDEX "TimesheetEntry_taxJobId_idx" ON "TimesheetEntry"("taxJobId");

ALTER TABLE "TaxJob" ADD CONSTRAINT "TaxJob_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TaxJob" ADD CONSTRAINT "TaxJob_dueDateEditedById_fkey" FOREIGN KEY ("dueDateEditedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TaxJob" ADD CONSTRAINT "TaxJob_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TaxStageChange" ADD CONSTRAINT "TaxStageChange_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "TaxJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TaxStageChange" ADD CONSTRAINT "TaxStageChange_byId_fkey" FOREIGN KEY ("byId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TimesheetEntry" ADD CONSTRAINT "TimesheetEntry_taxJobId_fkey" FOREIGN KEY ("taxJobId") REFERENCES "TaxJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
