-- The documents received for an audit: what, when and by whom.
CREATE TABLE "AuditDocument" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "receivedOn" DATE NOT NULL,
    "isAccounts" BOOLEAN NOT NULL DEFAULT false,
    "receivedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,

    CONSTRAINT "AuditDocument_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AuditDocument_jobId_idx" ON "AuditDocument"("jobId");

ALTER TABLE "AuditDocument" ADD CONSTRAINT "AuditDocument_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "AuditJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditDocument" ADD CONSTRAINT "AuditDocument_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditDocument" ADD CONSTRAINT "AuditDocument_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
