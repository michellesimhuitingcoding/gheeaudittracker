-- The day a tax form was submitted, and who recorded it.
ALTER TABLE "TaxJob" ADD COLUMN "submittedOn" DATE;
ALTER TABLE "TaxJob" ADD COLUMN "submittedById" TEXT;
ALTER TABLE "TaxJob" ADD CONSTRAINT "TaxJob_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
