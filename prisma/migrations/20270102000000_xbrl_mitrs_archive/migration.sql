-- XBRL generated (compulsory before Secretarial), MITRS on the Form C job, and archiving an audit.
ALTER TABLE "AuditJob" ADD COLUMN "xbrlGeneratedAt" DATE,
  ADD COLUMN "xbrlGeneratedById" TEXT,
  ADD COLUMN "archivedAt" TIMESTAMP(3),
  ADD COLUMN "archivedById" TEXT;
ALTER TABLE "TaxJob" ADD COLUMN "mitrsUploadedAt" DATE,
  ADD COLUMN "mitrsUploadedById" TEXT;

ALTER TABLE "AuditJob" ADD CONSTRAINT "AuditJob_xbrlGeneratedById_fkey" FOREIGN KEY ("xbrlGeneratedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditJob" ADD CONSTRAINT "AuditJob_archivedById_fkey" FOREIGN KEY ("archivedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TaxJob" ADD CONSTRAINT "TaxJob_mitrsUploadedById_fkey" FOREIGN KEY ("mitrsUploadedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TYPE "NotificationKind" ADD VALUE 'XBRL_WAITING';
