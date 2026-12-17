-- Monthly overtime claims: staff, then Manager, then Partner.
CREATE TYPE "OvertimeStatus" AS ENUM ('SUBMITTED', 'REVIEWED', 'SIGNED', 'RETURNED');
CREATE TABLE "OvertimeClaim" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "hours" DECIMAL(6,2) NOT NULL,
    "lines" JSONB NOT NULL,
    "note" TEXT,
    "status" "OvertimeStatus" NOT NULL DEFAULT 'SUBMITTED',
    "managerId" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "signedById" TEXT,
    "signedAt" TIMESTAMP(3),
    "returnedById" TEXT,
    "returnedAt" TIMESTAMP(3),
    "returnReason" TEXT,

    CONSTRAINT "OvertimeClaim_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OvertimeClaim_staffId_year_month_key" ON "OvertimeClaim"("staffId", "year", "month");
CREATE INDEX "OvertimeClaim_status_managerId_idx" ON "OvertimeClaim"("status", "managerId");
ALTER TABLE "OvertimeClaim" ADD CONSTRAINT "OvertimeClaim_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OvertimeClaim" ADD CONSTRAINT "OvertimeClaim_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OvertimeClaim" ADD CONSTRAINT "OvertimeClaim_signedById_fkey" FOREIGN KEY ("signedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OvertimeClaim" ADD CONSTRAINT "OvertimeClaim_returnedById_fkey" FOREIGN KEY ("returnedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
