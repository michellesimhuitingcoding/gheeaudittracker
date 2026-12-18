-- Audit Admin Manager is removed. Anyone still on it becomes Audit Administrative first.
UPDATE "Staff" SET "role" = 'AUDIT_ADMINISTRATIVE' WHERE "role" = 'AUDIT_ADMIN_MANAGER';

CREATE TYPE "Role_new" AS ENUM ('JUNIOR_1', 'JUNIOR_2', 'SENIOR_1', 'SENIOR_2', 'ASSISTANT_MANAGER', 'MANAGER', 'SENIOR_MANAGER', 'PARTNER', 'ADMIN', 'AUDIT_ADMINISTRATIVE', 'AUDIT_ADMIN_ASSISTANT', 'SECRETARIAL', 'SECRETARIAL_ASSISTANT', 'MASTER_ADMIN');
ALTER TABLE "Staff" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TYPE "Role" RENAME TO "Role_old";
ALTER TYPE "Role_new" RENAME TO "Role";
DROP TYPE "Role_old";
