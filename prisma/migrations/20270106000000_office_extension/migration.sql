-- Office phone extension shown on the Staff page.
ALTER TABLE "Staff" ADD COLUMN "officeExtension" TEXT;
-- A withdrawn strike off or winding up case keeps its history.
ALTER TABLE "ClosureCase" ADD COLUMN "withdrawnAt" TIMESTAMP(3);
