-- A confirmed tax basis period and year of assessment on a tax job. Additive only.
ALTER TABLE "TaxJob" ADD COLUMN "basisStart" DATE,
ADD COLUMN "basisEnd" DATE,
ADD COLUMN "basisYa" INTEGER;
