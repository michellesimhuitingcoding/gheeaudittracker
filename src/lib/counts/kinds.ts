import type { CountKind, TimesheetCategory } from "@/generated/prisma/enums";

export const COUNTS: readonly { kind: CountKind; label: string; flag: "needsStockCount" | "needsCashCount" | "needsPpeSighting"; category: TimesheetCategory }[] = [
  { kind: "STOCK", label: "Stock count", flag: "needsStockCount", category: "STOCK_COUNT" },
  { kind: "CASH", label: "Cash count", flag: "needsCashCount", category: "CASH_COUNT" },
  { kind: "PPE", label: "PPE sighting", flag: "needsPpeSighting", category: "PPE_SIGHTING" },
];
export const COUNT_CATEGORIES: readonly TimesheetCategory[] = COUNTS.map((count) => count.category);
