-- A bookkeeping bill is either Bookkeeping or Others.
CREATE TYPE "BookkeepingCategory" AS ENUM ('BOOKKEEPING', 'OTHERS');

ALTER TABLE "BookkeepingBill" ADD COLUMN "category" "BookkeepingCategory" NOT NULL DEFAULT 'BOOKKEEPING';
