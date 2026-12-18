-- An account locks after repeated wrong passwords; only the Master Admin unlocks it.
ALTER TABLE "Staff" ADD COLUMN "failedLogins" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Staff" ADD COLUMN "lockedAt" TIMESTAMP(3);
