ALTER TYPE "NotificationKind" ADD VALUE 'NOTE_ADDED';
ALTER TYPE "NotificationKind" ADD VALUE 'TIME_TO_BILL';

CREATE TABLE "TimeBilling" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "upTo" DATE NOT NULL,
    "hours" DECIMAL(8,2) NOT NULL,
    "sentById" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "billedById" TEXT,
    "billedAt" TIMESTAMP(3),

    CONSTRAINT "TimeBilling_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TimeBilling_jobId_upTo_idx" ON "TimeBilling"("jobId", "upTo");

ALTER TABLE "TimeBilling" ADD CONSTRAINT "TimeBilling_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "AuditJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TimeBilling" ADD CONSTRAINT "TimeBilling_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TimeBilling" ADD CONSTRAINT "TimeBilling_billedById_fkey" FOREIGN KEY ("billedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
