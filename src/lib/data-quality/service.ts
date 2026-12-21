import { JOINT_NOW } from "@/lib/clients/manager-of";
import { db } from "@/lib/db";
import type { Role } from "@/generated/prisma/enums";
import { possibleDuplicates } from "./names";

// Who may open the data-quality page. It lists gaps; fixing them stays with each page's own permissions.
export const VIEW_DATA_QUALITY: readonly Role[] = ["MASTER_ADMIN", "ADMIN", "AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT"];

// Staff who keep a timesheet need an hourly rate or their time is costed at nothing.
const KEEPS_TIMESHEET: readonly Role[] = ["JUNIOR_1", "JUNIOR_2", "ACCOUNT_ASSISTANT", "SENIOR_1", "SENIOR_2", "ASSISTANT_MANAGER", "MANAGER", "SENIOR_MANAGER", "PARTNER"];

export async function dataQualityReport() {
  const [noRate, noTin, openNoPic, unbilledNoInvoice, clients, noSecretarialFirm, noActiveManager] = await Promise.all([
    db.staff.findMany({ where: { active: true, hourlyRate: null, role: { in: [...KEEPS_TIMESHEET] } }, orderBy: { name: "asc" }, select: { id: true, name: true, role: true } }),
    db.client.findMany({ where: { status: "ACTIVE", tin: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.auditJob.findMany({
      // No person in charge, or the person in charge has left (inactive): the job still needs someone to handle it.
      where: { stage: { not: null }, archivedAt: null, client: { status: "ACTIVE", OR: [{ seniorId: null }, { senior: { is: { active: false } } }] } },
      orderBy: { client: { name: "asc" } },
      select: { id: true, year: true, client: { select: { id: true, name: true, senior: { select: { name: true, active: true } } } } },
    }),
    db.timeBilling.findMany({
      where: { billedAt: { not: null }, invoiceNo: null, noChargeReason: null, amount: { gt: 0 } },
      orderBy: { billedAt: "desc" },
      take: 200,
      select: { id: true, amount: true, billedAt: true, job: { select: { client: { select: { id: true, name: true } } } }, taxJob: { select: { client: { select: { id: true, name: true } } } } },
    }),
    db.client.findMany({ select: { id: true, name: true } }),
    // The secretarial work is not with us, and nobody has said which firm does it.
    db.client.findMany({
      where: { status: "ACTIVE", removedAt: null, entityType: "SDN_BHD", NOT: { services: { has: "SECRETARIAL" } }, OR: [{ secretarialFirm: null }, { secretarialFirm: "" }] },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    // A company whose primary Manager has left (or was never set). A joint Manager can be made the primary on the company page.
    db.client.findMany({
      where: { status: "ACTIVE", removedAt: null, OR: [{ managerId: null }, { manager: { is: { active: false } } }] },
      orderBy: { name: "asc" },
      select: { id: true, name: true, manager: { select: { name: true } }, jointManagers: JOINT_NOW },
    }),
  ]);
  return { noRate, noTin, openNoPic, unbilledNoInvoice, noSecretarialFirm, noActiveManager, duplicates: possibleDuplicates(clients) };
}
