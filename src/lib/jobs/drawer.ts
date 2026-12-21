// The progress drawer is opened with URL parameters, so it works from any page
// and a link to it can be shared:
//   ?drawer=<client id>&fy=<year>&tab=progress|details|hours
// `fy` may be a period's year end (YYYY-MM-DD) when a company has two audits in one calendar year.
export const DRAWER_TABS = ["progress", "details", "hours"] as const;
export type DrawerTab = (typeof DRAWER_TABS)[number];

export const DRAWER_TAB_LABELS: Record<DrawerTab, string> = {
  progress: "Progress & Updates",
  details: "Client Details & Team",
  hours: "Hours & Handover Log",
};

export type DrawerRequest = { clientId: string; year?: number; periodEnd?: string; tab: DrawerTab };

type RawSearch = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function parseDrawer(raw: RawSearch): DrawerRequest | null {
  const clientId = first(raw.drawer)?.trim().slice(0, 40);
  if (!clientId) return null;
  const fy = first(raw.fy) ?? "";
  const periodEnd = /^\d{4}-\d{2}-\d{2}$/.test(fy) ? fy : undefined;
  const year = Number(periodEnd ? fy.slice(0, 4) : fy);
  const tab = DRAWER_TABS.find((candidate) => candidate === first(raw.tab)) ?? "progress";
  return { clientId, year: Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : undefined, ...(periodEnd ? { periodEnd } : {}), tab };
}

const DRAWER_KEYS = ["drawer", "fy", "tab"];

// The page's own address with the drawer parameters set (or removed, if `open` is null).
export function drawerHref(
  basePath: string,
  raw: RawSearch,
  open: { clientId: string; year?: number | null; periodEnd?: string | null; tab?: DrawerTab } | null,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    const text = first(value);
    if (text && !DRAWER_KEYS.includes(key)) params.set(key, text);
  }
  if (open) {
    params.set("drawer", open.clientId);
    if (open.periodEnd) params.set("fy", open.periodEnd);
    else if (open.year) params.set("fy", String(open.year));
    if (open.tab && open.tab !== "progress") params.set("tab", open.tab);
  }
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}
