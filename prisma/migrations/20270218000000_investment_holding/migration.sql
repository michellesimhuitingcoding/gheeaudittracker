-- Optional investment holding classification (separate from active or dormant). Additive only.
ALTER TABLE "Client" ADD COLUMN "investmentHolding" BOOLEAN;
