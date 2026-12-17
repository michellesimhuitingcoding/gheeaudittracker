-- Deadlines the firm sets for itself.
CREATE TABLE "FirmDeadline" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FirmDeadline_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FirmDeadline_date_idx" ON "FirmDeadline"("date");
ALTER TABLE "FirmDeadline" ADD CONSTRAINT "FirmDeadline_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
