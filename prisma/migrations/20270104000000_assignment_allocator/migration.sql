-- Who allocated the PIC and each assigned person, and when. Old assignments stay empty.
ALTER TABLE "Client" ADD COLUMN "seniorAllocatedById" TEXT, ADD COLUMN "seniorAllocatedAt" TIMESTAMP(3);
ALTER TABLE "ClientAssignedStaff" ADD COLUMN "allocatedById" TEXT, ADD COLUMN "allocatedAt" TIMESTAMP(3);
ALTER TABLE "Client" ADD CONSTRAINT "Client_seniorAllocatedById_fkey" FOREIGN KEY ("seniorAllocatedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClientAssignedStaff" ADD CONSTRAINT "ClientAssignedStaff_allocatedById_fkey" FOREIGN KEY ("allocatedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
