-- Despatch is either sent back by the company or collected by the client.
CREATE TYPE "DespatchMethod" AS ENUM ('BY_COMPANY', 'CLIENT_COLLECTED');

ALTER TABLE "AuditJob" ADD COLUMN "despatchMethod" "DespatchMethod";
ALTER TABLE "TaxJob" ADD COLUMN "despatchMethod" "DespatchMethod";

-- A despatch recorded before this was asked was sent by the company.
UPDATE "AuditJob" SET "despatchMethod" = 'BY_COMPANY' WHERE "despatchedAt" IS NOT NULL;
UPDATE "TaxJob" SET "despatchMethod" = 'BY_COMPANY' WHERE "despatchedAt" IS NOT NULL;
