-- AlterTable: the dates Audit Admin printed the report and Admin raised the bill.
ALTER TABLE "AuditJob" ADD COLUMN "printedAt" DATE,
ADD COLUMN "billedAt" DATE;
