-- CreateEnum
CREATE TYPE "OtCheckStatus" AS ENUM ('MATCH', 'MISMATCH');

-- CreateTable
CREATE TABLE "OtClaimCheck" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "claimedHours" DECIMAL(6,2) NOT NULL,
    "loggedHours" DECIMAL(6,2) NOT NULL,
    "auditHours" DECIMAL(6,2) NOT NULL,
    "taxHours" DECIMAL(6,2) NOT NULL,
    "status" "OtCheckStatus" NOT NULL,
    "claimRef" TEXT,
    "note" TEXT,
    "fingerprint" TEXT NOT NULL,
    "checkedById" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtClaimCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OtClaimCheck_staffId_month_checkedAt_idx" ON "OtClaimCheck"("staffId", "month", "checkedAt");

-- AddForeignKey
ALTER TABLE "OtClaimCheck" ADD CONSTRAINT "OtClaimCheck_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OtClaimCheck" ADD CONSTRAINT "OtClaimCheck_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

