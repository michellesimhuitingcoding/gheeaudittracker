-- Additive only: CP204 revise-or-not reminders.
CREATE TYPE "TaxReminderStatus" AS ENUM ('OPEN', 'REVISED', 'NO_CHANGE');

CREATE TABLE "TaxRevisionReminder" (
    "id" TEXT NOT NULL,
    "taxJobId" TEXT NOT NULL,
    "month" INTEGER NOT NULL,
    "opensOn" DATE NOT NULL,
    "calculatedDueOn" DATE NOT NULL,
    "dueOn" DATE NOT NULL,
    "status" "TaxReminderStatus" NOT NULL DEFAULT 'OPEN',
    "answeredById" TEXT,
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaxRevisionReminder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TaxRevisionReminder_taxJobId_month_key" ON "TaxRevisionReminder"("taxJobId", "month");
CREATE INDEX "TaxRevisionReminder_status_opensOn_idx" ON "TaxRevisionReminder"("status", "opensOn");

ALTER TABLE "TaxRevisionReminder" ADD CONSTRAINT "TaxRevisionReminder_taxJobId_fkey" FOREIGN KEY ("taxJobId") REFERENCES "TaxJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TaxRevisionReminder" ADD CONSTRAINT "TaxRevisionReminder_answeredById_fkey" FOREIGN KEY ("answeredById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
