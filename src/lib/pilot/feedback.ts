import { randomUUID } from "node:crypto";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";

// Pilot Feedback Centre. Sandbox trial only, off by default, isolated from every business record.
// Nothing here is sent outside the system. Feedback text is never written to the audit log or to Git.

export const CATEGORIES = {
  FUNCTIONALITY: "Functionality",
  USABILITY: "Usability",
  MISSING_INFORMATION: "Missing information",
  DUPLICATE_ENTRY: "Duplicate entry",
  LAYOUT_READABILITY: "Layout or readability",
  SUGGESTION: "Improvement suggestion",
} as const;
export const IMPACTS = {
  BLOCKED: "Cannot continue work",
  INCONVENIENT: "Inconvenient, but can continue",
  MINOR: "Minor improvement",
} as const;
export const STATUSES = { OPEN: "Open", UNDER_REVIEW: "Under review", RESOLVED: "Resolved", RETESTED: "Retested" } as const;
export type Category = keyof typeof CATEGORIES;
export type Impact = keyof typeof IMPACTS;
export type Status = keyof typeof STATUSES;

// Who sees every submission and who may change status. Reviewers are named by the Master Admin and can read and export only.
export const MANAGE_FEEDBACK: readonly Role[] = ["MASTER_ADMIN", "PARTNER"];
export const BUILD_VERSION = process.env.BUILD_VERSION ?? "0.1.0-sandbox";

type Actor = { id: string; role: Role };
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

// ---- Pilot mode (a row of its own in FirmSettings, so the business settings are untouched) ----
const MODE_ID = "pilot";
type Mode = { enabled: boolean; reviewerIds: string[] };
export async function pilotMode(): Promise<Mode> {
  const row = await db.firmSettings.findUnique({ where: { id: MODE_ID } });
  const v = (row?.values ?? {}) as Partial<Mode>;
  return { enabled: v.enabled === true, reviewerIds: Array.isArray(v.reviewerIds) ? v.reviewerIds.filter((x): x is string => typeof x === "string") : [] };
}

export async function setPilotMode(actor: Actor, input: { enabled?: unknown; reviewerIds?: unknown }): Promise<Result> {
  if (actor.role !== "MASTER_ADMIN") return { ok: false, error: "Only the Master Admin can switch pilot mode on or off." };
  const reviewerIds = [...new Set(Array.isArray(input.reviewerIds) ? input.reviewerIds.filter((x): x is string => typeof x === "string" && x.length <= 40) : [])].slice(0, 20);
  const valid = reviewerIds.length ? await db.staff.findMany({ where: { id: { in: reviewerIds }, active: true }, select: { id: true } }) : [];
  const values = { enabled: input.enabled === true || input.enabled === "on", reviewerIds: valid.map((s) => s.id) };
  await db.$transaction(async (tx) => {
    await tx.firmSettings.upsert({ where: { id: MODE_ID }, create: { id: MODE_ID, values, updatedById: actor.id }, update: { values, updatedById: actor.id } });
    await recordAudit(tx, { action: "PILOT_MODE_CHANGED", actorId: actor.id, entityType: "FirmSettings", entityId: MODE_ID, changes: { enabled: values.enabled, reviewers: values.reviewerIds.length } });
  });
  return { ok: true };
}

export type Access = "ALL" | "OWN" | "NONE";
export async function feedbackAccess(actor: Actor): Promise<{ enabled: boolean; view: Access; manage: boolean }> {
  const mode = await pilotMode();
  const manage = MANAGE_FEEDBACK.includes(actor.role);
  const reviewer = mode.reviewerIds.includes(actor.id);
  return { enabled: mode.enabled, view: !mode.enabled ? "NONE" : manage || reviewer ? "ALL" : "OWN", manage: mode.enabled && manage };
}

// ---- What is captured automatically ----
const LABELS: Record<string, string> = {
  "": "Home", clients: "Clients", jobs: "Jobs", "tax-jobs": "Tax jobs", "open-jobs": "Open jobs", workload: "Job Planning", timesheet: "Timesheet",
  calendar: "Calendar", monitor: "Monitor", audit: "Audit log", staff: "Staff", settings: "Settings", closures: "Closures", notifications: "Notifications",
  billing: "Billing", rates: "Rates and holidays", backup: "Backup",
};
const ID_LIKE = /^(c[a-z0-9]{20,}|[0-9a-f]{8}-[0-9a-f-]{27,}|\d{5,})$/i;
// Path only, identifiers removed, so a page address can never point to one client.
export function cleanPage(raw: unknown): string {
  const path = String(raw ?? "/").split(/[?#]/)[0].slice(0, 200);
  const parts = path.split("/").filter(Boolean).slice(0, 6).map((p) => (ID_LIKE.test(p) ? ":id" : p.slice(0, 40)));
  return `/${parts.join("/")}`;
}
export function moduleOf(page: string): string {
  const first = page.split("/").filter(Boolean)[0] ?? "";
  return LABELS[first] ?? (first ? first.charAt(0).toUpperCase() + first.slice(1).replace(/-/g, " ") : "Home");
}

export type SubmitInput = { clientKey?: unknown; page?: unknown; category?: unknown; impact?: unknown; whatHappened?: unknown; expected?: unknown; rating?: unknown };
const clean = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export async function submitFeedback(actor: Actor, input: SubmitInput, now = new Date()): Promise<Result<{ duplicate: boolean }>> {
  const mode = await pilotMode();
  if (!mode.enabled) return { ok: false, error: "Pilot feedback is not switched on." };
  const category = String(input.category ?? "") as Category;
  const impact = String(input.impact ?? "") as Impact;
  const what = String(input.whatHappened ?? "").trim();
  const expected = String(input.expected ?? "").trim();
  const rating = Number(input.rating);
  if (!(category in CATEGORIES)) return { ok: false, error: "Choose a category." };
  if (!(impact in IMPACTS)) return { ok: false, error: "Choose how much it affected your work." };
  if (what.length < 5) return { ok: false, error: "Say what happened (at least a few words)." };
  if (what.length > 1500 || expected.length > 1500) return { ok: false, error: "Please keep each answer under 1,500 characters." };
  if (expected.length < 3) return { ok: false, error: "Say what you expected to happen." };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, error: "Give an ease-of-use rating from 1 to 5." };
  const key = clean(input.clientKey, 80) || randomUUID();
  const me = await db.staff.findUnique({ where: { id: actor.id }, select: { id: true, staffId: true, name: true, role: true, active: true } });
  if (!me?.active) return { ok: false, error: "Your account is not active." };

  // The same form sent twice (a double click, a retry) carries the same key and is stored once.
  const same = await db.pilotFeedback.findUnique({ where: { clientKey: key }, select: { staffRowId: true } });
  if (same) return same.staffRowId === me.id ? { ok: true, duplicate: true } : { ok: false, error: "That form was already used. Please open a fresh one." };
  // Identical wording from the same person in the last 5 minutes is the same report.
  const recent = await db.pilotFeedback.findFirst({ where: { staffRowId: me.id, whatHappened: what, expected, category, createdAt: { gte: new Date(now.getTime() - 5 * 60_000) } }, select: { id: true } });
  if (recent) return { ok: true, duplicate: true };

  const page = cleanPage(input.page);
  try {
    await db.pilotFeedback.create({ data: { clientKey: key, staffRowId: me.id, testerId: me.staffId, testerName: me.name, role: me.role, page, module: moduleOf(page), buildVersion: BUILD_VERSION, category, impact, whatHappened: what, expected, rating, createdAt: now } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return { ok: true, duplicate: true }; // two clicks raced
    throw e;
  }
  return { ok: true, duplicate: false };
}

// ---- Reading ----
export type Filters = { status?: string; module?: string; category?: string; impact?: string; role?: string; tester?: string };
function where(f: Filters) {
  const w: Record<string, string> = {};
  if (f.status && f.status in STATUSES) w.status = f.status;
  if (f.category && f.category in CATEGORIES) w.category = f.category;
  if (f.impact && f.impact in IMPACTS) w.impact = f.impact;
  if (f.module) w.module = f.module.slice(0, 60);
  if (f.role) w.role = f.role.slice(0, 40);
  if (f.tester) w.testerId = f.tester.slice(0, 40);
  return w;
}

export async function listFeedback(actor: Actor, f: Filters = {}) {
  const a = await feedbackAccess(actor);
  if (a.view === "NONE") return null;
  const rows = await db.pilotFeedback.findMany({ where: { ...where(f), ...(a.view === "OWN" ? { staffRowId: actor.id } : {}) }, orderBy: { createdAt: "desc" }, take: 2000 });
  return { rows, access: a };
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100) / 100 : null);
type Row = { testerId: string; testerName: string; role: string; module: string; category: string; impact: string; status: string; rating: number };
export function summarise(rows: Row[]) {
  const count = (key: keyof Row) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(String(r[key]), (m.get(String(r[key])) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const byModule = new Map<string, number[]>();
  const byTester = new Map<string, { name: string; ratings: number[] }>();
  for (const r of rows) {
    byModule.set(r.module, [...(byModule.get(r.module) ?? []), r.rating]);
    const t = byTester.get(r.testerId) ?? { name: r.testerName, ratings: [] };
    t.ratings.push(r.rating);
    byTester.set(r.testerId, t);
  }
  return {
    total: rows.length,
    overall: avg(rows.map((r) => r.rating)),
    byRole: count("role"), byModule: count("module"), byCategory: count("category"), byImpact: count("impact"), byStatus: count("status"),
    ratingByModule: [...byModule.entries()].map(([module, rs]) => ({ module, average: avg(rs), n: rs.length })).sort((a, b) => (a.average ?? 0) - (b.average ?? 0)),
    testers: [...byTester.entries()].map(([id, t]) => ({ id, name: t.name, submissions: t.ratings.length, average: avg(t.ratings) })).sort((a, b) => b.submissions - a.submissions),
  };
}

// Active staff who have not yet sent anything, so management can see who has not taken part.
export async function nonParticipants(actor: Actor) {
  const a = await feedbackAccess(actor);
  if (a.view !== "ALL") return [];
  const sent = await db.pilotFeedback.findMany({ distinct: ["staffRowId"], select: { staffRowId: true } });
  return db.staff.findMany({ where: { active: true, id: { notIn: sent.map((s) => s.staffRowId) }, role: { notIn: ["MASTER_ADMIN"] } }, select: { staffId: true, name: true, role: true }, orderBy: { name: "asc" } });
}

export async function updateFeedback(actor: Actor, id: string, input: { status?: unknown; resolutionNote?: unknown; fixReference?: unknown }): Promise<Result> {
  const a = await feedbackAccess(actor);
  if (!a.manage) return { ok: false, error: "You do not have permission to change feedback." };
  const status = String(input.status ?? "") as Status;
  if (!(status in STATUSES)) return { ok: false, error: "Choose a status." };
  const note = clean(input.resolutionNote, 1000);
  const ref = clean(input.fixReference, 120);
  if ((status === "RESOLVED" || status === "RETESTED") && !note) return { ok: false, error: "Add a resolution note before marking it resolved or retested." };
  const row = await db.pilotFeedback.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!row) return { ok: false, error: "That feedback was not found." };
  await db.$transaction(async (tx) => {
    await tx.pilotFeedback.update({ where: { id }, data: { status, resolutionNote: note || null, fixReference: ref || null, updatedById: actor.id } });
    await recordAudit(tx, { action: "PILOT_FEEDBACK_UPDATED", actorId: actor.id, entityType: "PilotFeedback", entityId: id, changes: { from: row.status, to: status } });
  });
  return { ok: true };
}

// ---- Private CSV (opened by management and reviewers only; nothing is sent anywhere) ----
const cell = (v: unknown) => {
  let s = v instanceof Date ? v.toISOString() : String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stops a spreadsheet running text as a formula
  return `"${s.replace(/"/g, '""')}"`;
};
export async function feedbackCsv(actor: Actor, f: Filters = {}): Promise<string | null> {
  const a = await feedbackAccess(actor);
  if (a.view !== "ALL") return null;
  const rows = await db.pilotFeedback.findMany({ where: where(f), orderBy: { createdAt: "asc" }, take: 5000 });
  const head = ["Submitted (UTC)", "Tester ID", "Tester", "Role", "Page", "Module", "Build", "Category", "Impact", "What happened", "Expected", "Ease of use (1-5)", "Status", "Resolution note", "Fix reference"];
  const lines = rows.map((r) => [r.createdAt, r.testerId, r.testerName, r.role, r.page, r.module, r.buildVersion, CATEGORIES[r.category as Category] ?? r.category, IMPACTS[r.impact as Impact] ?? r.impact, r.whatHappened, r.expected, r.rating, STATUSES[r.status as Status] ?? r.status, r.resolutionNote, r.fixReference].map(cell).join(","));
  return [head.map(cell).join(","), ...lines].join("\r\n") + "\r\n";
}
