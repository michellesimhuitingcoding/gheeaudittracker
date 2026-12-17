-- Secretarial records two dates on an audit job: the report acknowledged, and the MBRS submitted.
ALTER TABLE "AuditJob" ADD COLUMN "reportAcknowledgedAt" DATE;
ALTER TABLE "AuditJob" ADD COLUMN "reportAcknowledgedById" TEXT;
ALTER TABLE "AuditJob" ADD COLUMN "mbrsSubmittedAt" DATE;
ALTER TABLE "AuditJob" ADD COLUMN "mbrsSubmittedById" TEXT;

ALTER TABLE "AuditJob" ADD CONSTRAINT "AuditJob_reportAcknowledgedById_fkey" FOREIGN KEY ("reportAcknowledgedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditJob" ADD CONSTRAINT "AuditJob_mbrsSubmittedById_fkey" FOREIGN KEY ("mbrsSubmittedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Despatch is no longer a required step: an audit job is complete once printing and billing are done.
-- Close the old "record the despatch" and "despatch not confirmed" notices on audit jobs.
UPDATE "Notification" SET "closedAt" = now()
WHERE "closedAt" IS NULL AND "jobId" IS NOT NULL AND "kind" IN ('YOUR_TURN', 'DESPATCH_CHECK')
  AND "jobId" IN (SELECT "id" FROM "AuditJob" WHERE "stage" = 'DESPATCH');
