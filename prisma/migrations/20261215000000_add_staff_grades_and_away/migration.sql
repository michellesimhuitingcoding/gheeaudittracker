-- Staff grades. RENAME VALUE keeps every existing row: Juniors become Junior 1
-- and Seniors become Senior 1. Prisma's generated version would drop the old values.
ALTER TYPE "Role" RENAME VALUE 'JUNIOR' TO 'JUNIOR_1';
ALTER TYPE "Role" RENAME VALUE 'SENIOR' TO 'SENIOR_1';
ALTER TYPE "Role" ADD VALUE 'JUNIOR_2' AFTER 'JUNIOR_1';
ALTER TYPE "Role" ADD VALUE 'SENIOR_2' AFTER 'SENIOR_1';
ALTER TYPE "Role" ADD VALUE 'ASSISTANT_MANAGER' BEFORE 'MANAGER';
ALTER TYPE "Role" ADD VALUE 'SENIOR_MANAGER' AFTER 'MANAGER';
ALTER TYPE "Role" ADD VALUE 'AUDIT_ADMINISTRATIVE' AFTER 'ADMIN';

-- Away dates.
ALTER TABLE "Staff" ADD COLUMN "unavailableFrom" DATE,
ADD COLUMN "unavailableTo" DATE,
ADD COLUMN "unavailableReason" TEXT;
