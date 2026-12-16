-- Additive only: strike off and winding up cases.
CREATE TYPE "ClosureType" AS ENUM ('STRIKE_OFF', 'WINDING_UP');
CREATE TYPE "ClosureStage" AS ENUM ('RESOLUTION_CESSATION', 'FINAL_ACCOUNTS_TAX_CLEARANCE', 'SSM_LODGEMENT_OR_LIQUIDATOR', 'GAZETTE_OR_ASSET_REALISATION', 'DISSOLVED_STRUCK_OFF');

CREATE TABLE "ClosureCase" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "type" "ClosureType" NOT NULL,
    "stage" "ClosureStage" NOT NULL DEFAULT 'RESOLUTION_CESSATION',
    "applicationDate" DATE NOT NULL,
    "cessationDate" DATE,
    "ssmReference" TEXT,
    "lhdnClearanceRef" TEXT,
    "gazetteDate" DATE,
    "liquidatorName" TEXT,
    "notes" TEXT,
    "initiatedById" TEXT NOT NULL,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClosureCase_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClosureUpdate" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "byId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fromStage" "ClosureStage",
    "toStage" "ClosureStage" NOT NULL,
    "summary" TEXT NOT NULL,

    CONSTRAINT "ClosureUpdate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClosureCase_clientId_key" ON "ClosureCase"("clientId");
CREATE INDEX "ClosureCase_stage_idx" ON "ClosureCase"("stage");
CREATE INDEX "ClosureUpdate_caseId_at_idx" ON "ClosureUpdate"("caseId", "at");

ALTER TABLE "ClosureCase" ADD CONSTRAINT "ClosureCase_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClosureCase" ADD CONSTRAINT "ClosureCase_initiatedById_fkey" FOREIGN KEY ("initiatedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClosureCase" ADD CONSTRAINT "ClosureCase_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClosureUpdate" ADD CONSTRAINT "ClosureUpdate_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "ClosureCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClosureUpdate" ADD CONSTRAINT "ClosureUpdate_byId_fkey" FOREIGN KEY ("byId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
