-- The Master Admin's notification and backup settings. One row; without it the defaults apply.
CREATE TABLE "FirmSettings" (
    "id" TEXT NOT NULL DEFAULT 'firm',
    "values" JSONB NOT NULL,
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FirmSettings_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "FirmSettings" ADD CONSTRAINT "FirmSettings_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
