import type { OvertimeStatus, Role } from "@/generated/prisma/enums";
import { isManagerRole, OPERATIONAL_ROLES } from "@/lib/roles";

// Who claims overtime. Managers and Partners approve claims, so they make none.
export const CLAIM_ROLES: readonly Role[] = [...OPERATIONAL_ROLES, "ADMIN", "AUDIT_ADMIN_ASSISTANT", "AUDIT_ADMIN_MANAGER"];
export const canClaimOvertime = (role: Role) => CLAIM_ROLES.includes(role);
// Everyone with a part in it: claimants, approvers, and the Master Admin who reads.
export const canViewOvertime = (role: Role) => canClaimOvertime(role) || isManagerRole(role) || role === "PARTNER" || role === "MASTER_ADMIN";
// Approved claims are read and downloaded by Admin (billing and payroll), the Partners and the Master Admin.
export const canViewApprovedClaims = (role: Role) => role === "PARTNER" || role === "ADMIN" || role === "MASTER_ADMIN";

export const STATUS_LABELS: Record<OvertimeStatus, string> = {
  SUBMITTED: "With the Manager",
  REVIEWED: "With the Partner",
  SIGNED: "Approved",
  RETURNED: "Returned",
};

export type ClaimMonth = { year: number; month: number };
export type ClaimLine = { date: string; hours: number; client: string; job: string; note: string };

export const monthName = ({ year, month }: ClaimMonth) =>
  new Intl.DateTimeFormat("en-MY", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(Date.UTC(year, month - 1, 1)));

// The months that can be claimed on `today` (YYYY-MM-DD): the current month, and the month before
// until the closing day. A closing day of 0 means no closing date.
export function openClaimMonths(today: string, closeDay: number): ClaimMonth[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const current = { year, month };
  const previous = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  return closeDay === 0 || Number(today.slice(8, 10)) <= closeDay ? [previous, current] : [current];
}

// The date a month's claim closes, or null when there is no closing date.
export function closingDate({ year, month }: ClaimMonth, closeDay: number): Date | null {
  return closeDay === 0 ? null : new Date(Date.UTC(year, month, closeDay));
}

// The Manager to offer first: the one whose clients took the most of these overtime hours.
export function suggestedManager(rows: readonly { hours: number; managerId: string | null }[]): string {
  const totals = new Map<string, number>();
  for (const row of rows) if (row.managerId) totals.set(row.managerId, (totals.get(row.managerId) ?? 0) + row.hours);
  return [...totals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

// One CSV cell that Excel reads as plain text: quoted, and never treated as a formula.
export function csvCell(value: string | number): string {
  if (typeof value === "number") return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export type ApprovedClaim = {
  staffId: string;
  name: string;
  year: number;
  month: number;
  hours: number;
  lines: ClaimLine[];
  manager: string;
  partner: string;
  approvedOn: string;
};

// The payroll file: every overtime entry of the approved claims, then one total per person.
export function payrollCsv(claims: readonly ApprovedClaim[]): string {
  const row = (cells: (string | number)[]) => cells.map(csvCell).join(",");
  const out = [row(["Staff ID", "Name", "Month", "Date", "Hours", "Client", "Job", "Work done", "Manager", "Partner", "Approved on"])];
  for (const claim of claims) {
    for (const line of claim.lines) {
      out.push(row([claim.staffId, claim.name, monthName(claim), line.date, line.hours, line.client, line.job, line.note, claim.manager, claim.partner, claim.approvedOn]));
    }
  }
  out.push("", row(["Staff ID", "Name", "Month", "Total hours"]));
  for (const claim of claims) out.push(row([claim.staffId, claim.name, monthName(claim), claim.hours]));
  // The mark at the start tells Excel the file is UTF-8.
  return `\uFEFF${out.join("\r\n")}\r\n`;
}
