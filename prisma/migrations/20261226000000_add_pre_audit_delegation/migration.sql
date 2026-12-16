-- AlterTable: the Partner can hand one job's pre-audit approval to the client's Manager.
ALTER TABLE "AuditJob" ADD COLUMN "preAuditDelegatedAt" TIMESTAMP(3),
ADD COLUMN "preAuditDelegatedById" TEXT;

-- AddForeignKey
ALTER TABLE "AuditJob" ADD CONSTRAINT "AuditJob_preAuditDelegatedById_fkey" FOREIGN KEY ("preAuditDelegatedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
