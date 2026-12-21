-- Verify the earlier backfill before the old (company, year) rule is replaced. Any audit job still without a period
-- gets one worked out from its year (marked DERIVED, never guessed as certain). The migration stops, changing nothing
-- further, if two audit jobs would end up on one period.
INSERT INTO "FinancialPeriod" ("id", "clientId", "endsOn", "basis")
SELECT 'fp_' || md5(random()::text || clock_timestamp()::text || a."id"), a."clientId",
       make_date(a."year", c."fyeMonth", LEAST(c."fyeDay", EXTRACT(DAY FROM (make_date(a."year", c."fyeMonth", 1) + INTERVAL '1 month - 1 day'))::int)), 'DERIVED'
FROM "AuditJob" a JOIN "Client" c ON c."id" = a."clientId" WHERE a."periodId" IS NULL
ON CONFLICT ("clientId", "endsOn") DO NOTHING;
UPDATE "AuditJob" a SET "periodId" = p."id"
FROM "Client" c, "FinancialPeriod" p
WHERE a."periodId" IS NULL AND c."id" = a."clientId" AND p."clientId" = a."clientId"
  AND p."endsOn" = make_date(a."year", c."fyeMonth", LEAST(c."fyeDay", EXTRACT(DAY FROM (make_date(a."year", c."fyeMonth", 1) + INTERVAL '1 month - 1 day'))::int));

-- CreateEnum
CREATE TYPE "PeriodSource" AS ENUM ('SIGNED_FINANCIAL_STATEMENTS', 'SSM_RECORD', 'TAX_RETURN', 'ENGAGEMENT_LETTER', 'CLIENT_CONFIRMATION', 'OTHER');

-- CreateEnum
CREATE TYPE "TeamOrigin" AS ENUM ('OPENED', 'FROZEN');

-- DropIndex
DROP INDEX "AuditJob_clientId_year_key";

-- AlterTable
ALTER TABLE "FinancialPeriod" ADD COLUMN     "startsOn" DATE;

-- CreateTable
CREATE TABLE "FinancialPeriodChange" (
    "id" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "fromDate" DATE,
    "toDate" DATE,
    "source" "PeriodSource" NOT NULL,
    "sourceNote" TEXT,
    "reason" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialPeriodChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodTeam" (
    "id" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "managerId" TEXT,
    "seniorId" TEXT,
    "jointManagerIds" TEXT[],
    "assignedStaffIds" TEXT[],
    "origin" "TeamOrigin" NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT,

    CONSTRAINT "PeriodTeam_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinancialPeriodChange_periodId_changedAt_idx" ON "FinancialPeriodChange"("periodId", "changedAt");

-- CreateIndex
CREATE INDEX "PeriodTeam_periodId_recordedAt_idx" ON "PeriodTeam"("periodId", "recordedAt");

-- CreateIndex
CREATE INDEX "AuditJob_clientId_year_idx" ON "AuditJob"("clientId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "AuditJob_periodId_key" ON "AuditJob"("periodId");

-- AddForeignKey
ALTER TABLE "FinancialPeriodChange" ADD CONSTRAINT "FinancialPeriodChange_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "FinancialPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialPeriodChange" ADD CONSTRAINT "FinancialPeriodChange_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodTeam" ADD CONSTRAINT "PeriodTeam_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "FinancialPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- From now on every audit job has a period, even one inserted by a path that does not set it: the period is worked
-- out from the year and the company's year end (DERIVED) and the one-audit-per-period rule decides the rest.
CREATE FUNCTION "audit_job_set_period"() RETURNS trigger AS $$
DECLARE
  c RECORD;
  end_date date;
BEGIN
  IF NEW."periodId" IS NULL THEN
    SELECT "fyeDay", "fyeMonth" INTO c FROM "Client" WHERE "id" = NEW."clientId";
    end_date := make_date(NEW."year", c."fyeMonth", LEAST(c."fyeDay", EXTRACT(DAY FROM (make_date(NEW."year", c."fyeMonth", 1) + INTERVAL '1 month - 1 day'))::int));
    INSERT INTO "FinancialPeriod" ("id", "clientId", "endsOn", "basis")
    VALUES ('fp_' || md5(random()::text || clock_timestamp()::text || NEW."id"), NEW."clientId", end_date, 'DERIVED')
    ON CONFLICT ("clientId", "endsOn") DO NOTHING;
    SELECT "id" INTO NEW."periodId" FROM "FinancialPeriod" WHERE "clientId" = NEW."clientId" AND "endsOn" = end_date;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AuditJob_set_period" BEFORE INSERT ON "AuditJob" FOR EACH ROW EXECUTE FUNCTION "audit_job_set_period"();
