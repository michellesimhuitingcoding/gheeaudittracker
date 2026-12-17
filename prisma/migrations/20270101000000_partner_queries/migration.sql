-- A Partner's question on an audit job, the team's answer, and the closing.
CREATE TABLE "AuditQuery" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "raisedById" TEXT NOT NULL,
    "raisedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answer" TEXT,
    "answeredById" TEXT,
    "answeredAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "AuditQuery_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AuditQuery_jobId_idx" ON "AuditQuery"("jobId");

ALTER TABLE "AuditQuery" ADD CONSTRAINT "AuditQuery_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "AuditJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditQuery" ADD CONSTRAINT "AuditQuery_raisedById_fkey" FOREIGN KEY ("raisedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditQuery" ADD CONSTRAINT "AuditQuery_answeredById_fkey" FOREIGN KEY ("answeredById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditQuery" ADD CONSTRAINT "AuditQuery_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TYPE "NotificationKind" ADD VALUE 'PARTNER_QUERY';
ALTER TYPE "NotificationKind" ADD VALUE 'QUERY_ANSWERED';
