-- Government extensions of tax due dates.
CREATE TABLE "TaxExtension" (
    "id" TEXT NOT NULL,
    "form" "TaxForm" NOT NULL,
    "originalDue" DATE NOT NULL,
    "newDue" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaxExtension_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TaxExtension_form_originalDue_key" ON "TaxExtension"("form", "originalDue");

ALTER TABLE "TaxExtension" ADD CONSTRAINT "TaxExtension_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
