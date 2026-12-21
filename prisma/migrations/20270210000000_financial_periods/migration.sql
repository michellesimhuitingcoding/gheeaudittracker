-- CreateEnum
CREATE TYPE "PeriodBasis" AS ENUM ('RECORDED', 'CREATED', 'DERIVED', 'CONFIRMED');

-- AlterTable
ALTER TABLE "AuditJob" ADD COLUMN     "periodId" TEXT;

-- AlterTable
ALTER TABLE "TaxJob" ADD COLUMN     "periodId" TEXT;

-- CreateTable
CREATE TABLE "FinancialPeriod" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "endsOn" DATE NOT NULL,
    "basis" "PeriodBasis" NOT NULL,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinancialPeriod_clientId_idx" ON "FinancialPeriod"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialPeriod_clientId_endsOn_key" ON "FinancialPeriod"("clientId", "endsOn");

-- AddForeignKey
ALTER TABLE "AuditJob" ADD CONSTRAINT "AuditJob_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "FinancialPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxJob" ADD CONSTRAINT "TaxJob_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "FinancialPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialPeriod" ADD CONSTRAINT "FinancialPeriod_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialPeriod" ADD CONSTRAINT "FinancialPeriod_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill. Nothing is deleted or changed in existing rows except the new periodId link.
-- 1. A tax job's stored period end is a recorded fact (returns that follow the company's year end only).
INSERT INTO "FinancialPeriod" ("id", "clientId", "endsOn", "basis")
SELECT 'fp_' || md5(random()::text || clock_timestamp()::text || t."clientId" || t."periodEnd"::text), t."clientId", t."periodEnd", 'RECORDED'
FROM (SELECT DISTINCT "clientId", "periodEnd" FROM "TaxJob" WHERE "form" NOT IN ('FORM_BE', 'FORM_M', 'FORM_E', 'FORM_EA', 'CP58')) t
ON CONFLICT ("clientId", "endsOn") DO NOTHING;

-- 2. An audit takes the period of that company's Form C for the same year when there is one (recorded).
--    Otherwise its date is worked out from the year and today's year end, and marked DERIVED for a Manager to confirm.
INSERT INTO "FinancialPeriod" ("id", "clientId", "endsOn", "basis")
SELECT 'fp_' || md5(random()::text || clock_timestamp()::text || a."id"), a."clientId", d."endsOn", 'DERIVED'
FROM "AuditJob" a
JOIN "Client" c ON c."id" = a."clientId"
CROSS JOIN LATERAL (
  SELECT make_date(a."year", c."fyeMonth",
           LEAST(c."fyeDay", EXTRACT(DAY FROM (make_date(a."year", c."fyeMonth", 1) + INTERVAL '1 month - 1 day'))::int)) AS "endsOn"
) d
WHERE NOT EXISTS (
  SELECT 1 FROM "TaxJob" t WHERE t."clientId" = a."clientId" AND t."form" = 'FORM_C' AND EXTRACT(YEAR FROM t."periodEnd") = a."year"
)
ON CONFLICT ("clientId", "endsOn") DO NOTHING;

-- 3. Link the jobs.
UPDATE "TaxJob" t SET "periodId" = p."id"
FROM "FinancialPeriod" p
WHERE p."clientId" = t."clientId" AND p."endsOn" = t."periodEnd"
  AND t."form" NOT IN ('FORM_BE', 'FORM_M', 'FORM_E', 'FORM_EA', 'CP58');

UPDATE "AuditJob" a SET "periodId" = COALESCE(
  (SELECT t."periodId" FROM "TaxJob" t WHERE t."clientId" = a."clientId" AND t."form" = 'FORM_C' AND EXTRACT(YEAR FROM t."periodEnd") = a."year" LIMIT 1),
  (SELECT p."id" FROM "FinancialPeriod" p JOIN "Client" c ON c."id" = a."clientId"
    WHERE p."clientId" = a."clientId" AND p."endsOn" = make_date(a."year", c."fyeMonth",
      LEAST(c."fyeDay", EXTRACT(DAY FROM (make_date(a."year", c."fyeMonth", 1) + INTERVAL '1 month - 1 day'))::int)))
);
