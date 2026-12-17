import type { ClosureStage, ClosureType } from "@/generated/prisma/enums";

export const CLOSURE_TYPE_LABELS: Record<ClosureType, string> = {
  STRIKE_OFF: "Strike off",
  WINDING_UP: "Winding up",
};

// The badge shown next to the client's name across the app.
export const CLOSURE_BADGE_LABELS: Record<ClosureType, string> = {
  STRIKE_OFF: "STRIKE OFF",
  WINDING_UP: "WINDING UP",
};

export const CLOSURE_TYPE_NAMES: Record<ClosureType, string> = {
  STRIKE_OFF: "Strike off under Section 550, Companies Act 2016",
  WINDING_UP: "Winding up (members' voluntary, creditors' or court)",
};

export const CLOSURE_STAGES: readonly ClosureStage[] = [
  "RESOLUTION_CESSATION",
  "FINAL_ACCOUNTS_TAX_CLEARANCE",
  "SSM_LODGEMENT_OR_LIQUIDATOR",
  "GAZETTE_OR_ASSET_REALISATION",
  "DISSOLVED_STRUCK_OFF",
];

// The same five stages carry a different name on each track.
const STAGE_LABELS: Record<ClosureStage, Record<ClosureType, string>> = {
  RESOLUTION_CESSATION: {
    STRIKE_OFF: "Directors' and members' resolution, cessation of business",
    WINDING_UP: "Directors' and members' resolution, cessation of business",
  },
  FINAL_ACCOUNTS_TAX_CLEARANCE: {
    STRIKE_OFF: "Final accounts and LHDN tax clearance",
    WINDING_UP: "Final accounts and LHDN tax clearance",
  },
  SSM_LODGEMENT_OR_LIQUIDATOR: {
    STRIKE_OFF: "SSM Section 550 application lodged",
    WINDING_UP: "Liquidator appointed and lodged",
  },
  GAZETTE_OR_ASSET_REALISATION: {
    STRIKE_OFF: "Gazette notice period",
    WINDING_UP: "Asset realisation and final meeting",
  },
  DISSOLVED_STRUCK_OFF: {
    STRIKE_OFF: "Struck off",
    WINDING_UP: "Dissolved",
  },
};

export const closureStageLabel = (type: ClosureType, stage: ClosureStage): string => STAGE_LABELS[stage][type];

export function nextClosureStage(stage: ClosureStage): ClosureStage | null {
  const index = CLOSURE_STAGES.indexOf(stage);
  return CLOSURE_STAGES[index + 1] ?? null;
}

// A case is active until the company is struck off or dissolved.
export const isActiveClosure = (stage: ClosureStage): boolean => stage !== "DISSOLVED_STRUCK_OFF";

// The badge text: the track while it runs, then the outcome.
export const closureBadgeLabel = (type: ClosureType, stage: ClosureStage): string =>
  isActiveClosure(stage) ? CLOSURE_BADGE_LABELS[type] : type === "STRIKE_OFF" ? "STRUCK OFF" : "DISSOLVED";

export const CLOSURE_FILTERS = ["active", "strike-off", "winding-up", "finished", "withdrawn"] as const;
export type ClosureFilter = (typeof CLOSURE_FILTERS)[number];

export const CLOSURE_FILTER_LABELS: Record<ClosureFilter, string> = {
  active: "Active",
  "strike-off": "Strike off",
  "winding-up": "Winding up",
  finished: "Struck off / dissolved",
  withdrawn: "Withdrawn",
};

export function parseClosureFilter(value: string | undefined): ClosureFilter {
  return (CLOSURE_FILTERS as readonly string[]).includes(value ?? "") ? (value as ClosureFilter) : "active";
}

export function inClosureFilter(filter: ClosureFilter, row: { type: ClosureType; stage: ClosureStage; withdrawnAt?: Date | null }): boolean {
  if (filter === "withdrawn") return Boolean(row.withdrawnAt);
  if (row.withdrawnAt) return false;
  if (filter === "finished") return !isActiveClosure(row.stage);
  if (!isActiveClosure(row.stage)) return false;
  if (filter === "strike-off") return row.type === "STRIKE_OFF";
  if (filter === "winding-up") return row.type === "WINDING_UP";
  return true;
}
