-- CP204B tracking and basis-period confirmation. Additive only.
ALTER TYPE "TaxForm" ADD VALUE IF NOT EXISTS 'CP204B';
ALTER TABLE "TaxJob" ADD COLUMN "basisConfirmedAt" TIMESTAMP(3),
ADD COLUMN "basisConfirmedById" TEXT,
ADD COLUMN "basisConfirmedNote" TEXT;
