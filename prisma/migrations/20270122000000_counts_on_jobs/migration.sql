-- The stock, cash and PPE ticks move from the company to the audit job.
ALTER TABLE "AuditJob" ADD COLUMN "needsStockCount" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AuditJob" ADD COLUMN "needsCashCount" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AuditJob" ADD COLUMN "needsPpeSighting" BOOLEAN NOT NULL DEFAULT false;

-- Jobs not yet despatched take their company's ticks, so staff can keep logging count time.
-- Finished jobs, and every job opened from now on, start with all three off.
UPDATE "AuditJob" j
SET "needsStockCount" = c."needsStockCount",
    "needsCashCount" = c."needsCashCount",
    "needsPpeSighting" = c."needsPpeSighting"
FROM "Client" c
WHERE c."id" = j."clientId" AND j."despatchedAt" IS NULL;

-- A finished job that already has a recorded count keeps that tick, so its history still shows.
UPDATE "AuditJob" j SET "needsStockCount" = true WHERE EXISTS (SELECT 1 FROM "AuditCount" a WHERE a."jobId" = j."id" AND a."kind" = 'STOCK');
UPDATE "AuditJob" j SET "needsCashCount" = true WHERE EXISTS (SELECT 1 FROM "AuditCount" a WHERE a."jobId" = j."id" AND a."kind" = 'CASH');
UPDATE "AuditJob" j SET "needsPpeSighting" = true WHERE EXISTS (SELECT 1 FROM "AuditCount" a WHERE a."jobId" = j."id" AND a."kind" = 'PPE');

ALTER TABLE "Client" DROP COLUMN "needsStockCount";
ALTER TABLE "Client" DROP COLUMN "needsCashCount";
ALTER TABLE "Client" DROP COLUMN "needsPpeSighting";
