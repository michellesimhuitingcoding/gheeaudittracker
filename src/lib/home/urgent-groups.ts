import { db } from "@/lib/db";
import type { ChecklistQueue, ChecklistRow } from "@/lib/home/partner";
import { URGENT_GROUPS, urgentGroupOf } from "@/lib/home/urgent-group-rule";

// Sorts each urgent line into Audit, Tax, sole proprietor etc., or tax audit and others, from the job or company behind it.
export async function withUrgentGroups(queues: ChecklistQueue[]): Promise<ChecklistQueue[]> {
  const urgent = queues.find((queue) => queue.id === "urgent");
  if (!urgent || urgent.rows.length === 0) return queues;
  const idFrom = (row: ChecklistRow, pattern: RegExp) => pattern.exec(row.href)?.[1];
  const auditIds = urgent.rows.flatMap((row) => idFrom(row, /^\/jobs\/([^/?#]+)/) ?? []);
  const taxIds = urgent.rows.flatMap((row) => idFrom(row, /^\/tax-jobs\/([^/?#]+)/) ?? []);
  // A job not yet opened has no job id: its key carries the company id.
  const unopened = new Map(urgent.rows.flatMap((row) => (row.key.startsWith("su-") ? [[row.key, row.key.split("-")[1]] as const] : [])));
  const [audits, taxes, companies] = await Promise.all([
    db.auditJob.findMany({ where: { id: { in: auditIds } }, select: { id: true, client: { select: { entityType: true } } } }),
    db.taxJob.findMany({ where: { id: { in: taxIds } }, select: { id: true, form: true, client: { select: { entityType: true } } } }),
    db.client.findMany({ where: { id: { in: [...unopened.values()] } }, select: { id: true, entityType: true } }),
  ]);
  const auditType = new Map(audits.map((job) => [job.id, job.client.entityType]));
  const tax = new Map(taxes.map((job) => [job.id, job]));
  const companyType = new Map(companies.map((company) => [company.id, company.entityType]));

  const groupOf = (row: ChecklistRow) => {
    const auditId = idFrom(row, /^\/jobs\/([^/?#]+)/);
    if (auditId) return urgentGroupOf({ audit: true, entityType: auditType.get(auditId) });
    const taxId = idFrom(row, /^\/tax-jobs\/([^/?#]+)/);
    if (taxId) return urgentGroupOf({ audit: false, entityType: tax.get(taxId)?.client.entityType, form: tax.get(taxId)?.form });
    const clientId = unopened.get(row.key);
    // An unopened audit is named "Audit …"; anything else here (CP204 lines) is tax.
    if (clientId) return urgentGroupOf({ audit: row.detail.includes("· Audit"), entityType: companyType.get(clientId) });
    return urgentGroupOf({ audit: false });
  };
  const rows = urgent.rows.map((row) => ({ ...row, group: groupOf(row) }));
  return queues.map((queue) => (queue === urgent ? { ...urgent, rows, groups: URGENT_GROUPS } : queue));
}
