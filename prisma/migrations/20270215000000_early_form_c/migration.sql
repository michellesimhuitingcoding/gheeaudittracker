-- Early Form C drafting during Audit Final review, with a reconciliation to the final audit. Additive only.
ALTER TABLE "TaxJob" ADD COLUMN "earlyDraftAt" TIMESTAMP(3),
ADD COLUMN "earlyDraftById" TEXT,
ADD COLUMN "reconciledAt" TIMESTAMP(3),
ADD COLUMN "reconciledById" TEXT,
ADD COLUMN "reconciledStamp" TEXT,
ADD COLUMN "reconciledNote" TEXT;
