-- Pre-Audit: one record per audit job, with versions. Additive only.
CREATE TYPE "PreAuditState" AS ENUM ('DRAFT', 'SUBMITTED', 'SENT_TO_PARTNER', 'APPROVED');
CREATE TYPE "PreAuditVersionState" AS ENUM ('DRAFT', 'SUBMITTED', 'SENT_TO_PARTNER', 'APPROVED', 'RETURNED_TO_PIC', 'RETURNED_TO_MANAGER');

CREATE TABLE "PreAudit" (
    "id" TEXT NOT NULL,
    "auditJobId" TEXT NOT NULL,
    "state" "PreAuditState" NOT NULL DEFAULT 'DRAFT',
    "currentNumber" INTEGER NOT NULL DEFAULT 1,
    "delegatedToId" TEXT,
    "delegatedById" TEXT,
    "delegatedAt" TIMESTAMP(3),
    "delegatedVersion" INTEGER,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PreAudit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PreAuditVersion" (
    "id" TEXT NOT NULL,
    "preAuditId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "state" "PreAuditVersionState" NOT NULL DEFAULT 'DRAFT',
    "content" JSONB NOT NULL,
    "review" JSONB,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "savedById" TEXT,
    "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "sentAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "checklistConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "decisionNote" TEXT,
    CONSTRAINT "PreAuditVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PreAudit_auditJobId_key" ON "PreAudit"("auditJobId");
CREATE UNIQUE INDEX "PreAuditVersion_preAuditId_number_key" ON "PreAuditVersion"("preAuditId", "number");

ALTER TABLE "PreAudit" ADD CONSTRAINT "PreAudit_auditJobId_fkey" FOREIGN KEY ("auditJobId") REFERENCES "AuditJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PreAuditVersion" ADD CONSTRAINT "PreAuditVersion_preAuditId_fkey" FOREIGN KEY ("preAuditId") REFERENCES "PreAudit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
