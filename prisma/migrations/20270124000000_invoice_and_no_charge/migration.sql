-- Admin records an invoice number when a bill is raised; the Manager gives a reason when a part is not charged.
ALTER TABLE "TimeBilling" ADD COLUMN "invoiceNo" TEXT;
ALTER TABLE "TimeBilling" ADD COLUMN "noChargeReason" TEXT;
