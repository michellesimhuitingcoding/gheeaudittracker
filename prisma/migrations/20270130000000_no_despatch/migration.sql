-- A job may say there is nothing to despatch (for example the client collects the documents).
ALTER TABLE "AuditJob" ADD COLUMN "noDespatch" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "noDespatchNote" TEXT;
ALTER TABLE "TaxJob" ADD COLUMN "noDespatch" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "noDespatchNote" TEXT;
