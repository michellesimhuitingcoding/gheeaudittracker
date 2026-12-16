-- A new kind of notification: a nudge to the person in charge of a quiet tax job.
ALTER TYPE "NotificationKind" ADD VALUE 'NO_UPDATE_STAFF';

-- CreateTable
CREATE TABLE "TaxJobCheckIn" (
    "id" TEXT NOT NULL,
    "taxJobId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaxJobCheckIn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TaxJobCheckIn_taxJobId_createdAt_idx" ON "TaxJobCheckIn"("taxJobId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TaxJobCheckIn_taxJobId_staffId_date_key" ON "TaxJobCheckIn"("taxJobId", "staffId", "date");

-- AddForeignKey
ALTER TABLE "TaxJobCheckIn" ADD CONSTRAINT "TaxJobCheckIn_taxJobId_fkey" FOREIGN KEY ("taxJobId") REFERENCES "TaxJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxJobCheckIn" ADD CONSTRAINT "TaxJobCheckIn_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
