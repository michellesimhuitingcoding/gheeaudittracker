import { z } from "zod";
import { JOINT_NOW, isManagerOf } from "@/lib/clients/manager-of";
import { BookkeepingCategory, type Role } from "@/generated/prisma/enums";
import { diffFields, recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { INVOICE_PATTERN } from "@/lib/timesheet/billing";
import { MANAGER_ROLES } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Company = { managerId: string | null; jointManagers?: { staffId: string }[]; partnerId: string | null };

// Bookkeeping bills are issued outside Ghee Space, under this company. Ghee Space only records them.
export const BOOKKEEPING_BILLER = "B.C. Sim & Rakan Rakan Sdn Bhd";

const OFFICE_EDITORS: readonly Role[] = ["AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT", "ADMIN"];

// Admin staff may update any company; a Manager (of any grade) only their own.
export function canEditBookkeeping(actor: Actor, company: Company): boolean {
  if (OFFICE_EDITORS.includes(actor.role)) return true;
  return MANAGER_ROLES.includes(actor.role) && isManagerOf(actor.id, company);
}

// The name and phone are for everyone. The amounts are for those who edit, the company's Partner and the Master Admin (read only).
export function canSeeBookkeepingBills(actor: Actor, company: Company): boolean {
  return canEditBookkeeping(actor, company) || actor.role === "MASTER_ADMIN" || (actor.role === "PARTNER" && company.partnerId === actor.id);
}

const text = (max: number, label: string) => z.string().trim().max(max, `${label} is too long.`).optional().transform((value) => value || null);

const bookkeeperSchema = z
  .object({
    name: text(120, "The name"),
    phone: text(30, "The phone number"),
  })
  .superRefine((value, ctx) => {
    if (value.phone && !/^[0-9+\-\s()]{6,30}$/.test(value.phone)) ctx.addIssue({ code: "custom", path: ["phone"], message: "Use digits, spaces, + - ( ) only." });
    if (!value.name && value.phone) ctx.addIssue({ code: "custom", path: ["name"], message: "Enter the name too." });
  });

async function companyFor(clientId: string) {
  return db.client.findUnique({ where: { id: clientId }, select: { id: true, name: true, managerId: true, jointManagers: JOINT_NOW, partnerId: true, bookkeeperName: true, bookkeeperPhone: true } });
}

// Names who handles the company's bookkeeping. Leave both empty when nobody does.
export async function saveBookkeeper(actor: Actor, clientId: string, input: unknown): Promise<Result> {
  const company = await companyFor(clientId);
  if (!company) return { ok: false, error: "Company not found." };
  if (!canEditBookkeeping(actor, company)) return { ok: false, error: "You cannot change the bookkeeping details of this company." };
  const parsed = bookkeeperSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const next = { bookkeeperName: parsed.data.name, bookkeeperPhone: parsed.data.phone };
  const changes = diffFields({ bookkeeperName: company.bookkeeperName, bookkeeperPhone: company.bookkeeperPhone }, next, ["bookkeeperName", "bookkeeperPhone"]);
  if (Object.keys(changes).length === 0) return { ok: true, message: "No changes to save." };
  return db.$transaction(async (tx) => {
    await tx.client.update({ where: { id: clientId }, data: next });
    await recordAudit(tx, { action: "BOOKKEEPER_CHANGED", actorId: actor.id, entityType: "Client", entityId: clientId, changes });
    return { ok: true, message: "Bookkeeping details saved." };
  });
}

export const CATEGORY_LABELS: Record<BookkeepingCategory, string> = { BOOKKEEPING: "Bookkeeping", OTHERS: "Others" };

const billSchema = z
  .object({
  category: z.enum(BookkeepingCategory, { error: "Choose a category." }).default("BOOKKEEPING"),
  billedOn: z
    .string({ error: "Choose the invoice date." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the invoice date." })
    .refine((value) => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, { error: "Choose the invoice date." }),
  amount: z.coerce.number({ error: "Enter the amount." }).gt(0, { error: "The amount must be more than 0." }).max(99_999_999.99, { error: "The amount is too large." }),
  invoiceNo: z
    .string({ error: "Enter the invoice number." })
    .trim()
    .min(1, "Enter the invoice number.")
    .regex(INVOICE_PATTERN, "Use up to 40 letters, numbers, spaces, - / . or #."),
  note: text(200, "The note"),
  })
  .refine((bill) => bill.category !== "OTHERS" || bill.note, { path: ["note"], error: "Say what the bill is for." });

const money = (value: unknown) => Number(value).toFixed(2);
const day = (value: Date) => value.toISOString().slice(0, 10);

export async function addBookkeepingBill(actor: Actor, clientId: string, input: unknown): Promise<Result> {
  const company = await companyFor(clientId);
  if (!company) return { ok: false, error: "Company not found." };
  if (!canEditBookkeeping(actor, company)) return { ok: false, error: "You cannot record a bookkeeping bill for this company." };
  const parsed = billSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { category, billedOn, amount, invoiceNo, note } = parsed.data;
  return db.$transaction(async (tx) => {
    const bill = await tx.bookkeepingBill.create({ data: { clientId, category, billedOn: new Date(`${billedOn}T00:00:00Z`), amount, invoiceNo, note, createdById: actor.id } });
    await recordAudit(tx, { action: "BOOKKEEPING_BILL_ADDED", actorId: actor.id, entityType: "BookkeepingBill", entityId: bill.id, changes: { company: company.name, category: CATEGORY_LABELS[category], billedOn, bookkeepingAmount: money(amount), invoiceNo, note } });
    return { ok: true, message: "Bookkeeping bill recorded." };
  });
}

export async function updateBookkeepingBill(actor: Actor, billId: string, input: unknown): Promise<Result> {
  const bill = await db.bookkeepingBill.findUnique({ where: { id: billId }, include: { client: { select: { name: true, managerId: true, jointManagers: JOINT_NOW, partnerId: true } } } });
  if (!bill) return { ok: false, error: "Bill not found." };
  if (!canEditBookkeeping(actor, bill.client)) return { ok: false, error: "You cannot change this bookkeeping bill." };
  const parsed = billSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { category, billedOn, amount, invoiceNo, note } = parsed.data;
  const changes = diffFields(
    { category: CATEGORY_LABELS[bill.category], billedOn: day(bill.billedOn), bookkeepingAmount: money(bill.amount), invoiceNo: bill.invoiceNo, note: bill.note },
    { category: CATEGORY_LABELS[category], billedOn, bookkeepingAmount: money(amount), invoiceNo, note },
    ["category", "billedOn", "bookkeepingAmount", "invoiceNo", "note"],
  );
  if (Object.keys(changes).length === 0) return { ok: true, message: "No changes to save." };
  return db.$transaction(async (tx) => {
    await tx.bookkeepingBill.update({ where: { id: billId }, data: { category, billedOn: new Date(`${billedOn}T00:00:00Z`), amount, invoiceNo, note } });
    await recordAudit(tx, { action: "BOOKKEEPING_BILL_UPDATED", actorId: actor.id, entityType: "BookkeepingBill", entityId: billId, changes: { company: bill.client.name, ...changes } });
    return { ok: true, message: "Bookkeeping bill updated." };
  });
}

export async function removeBookkeepingBill(actor: Actor, billId: string): Promise<Result> {
  const bill = await db.bookkeepingBill.findUnique({ where: { id: billId }, include: { client: { select: { name: true, managerId: true, jointManagers: JOINT_NOW, partnerId: true } } } });
  if (!bill) return { ok: false, error: "Bill not found." };
  if (!canEditBookkeeping(actor, bill.client)) return { ok: false, error: "You cannot remove this bookkeeping bill." };
  return db.$transaction(async (tx) => {
    await tx.bookkeepingBill.delete({ where: { id: billId } });
    await recordAudit(tx, { action: "BOOKKEEPING_BILL_REMOVED", actorId: actor.id, entityType: "BookkeepingBill", entityId: billId, changes: { company: bill.client.name, category: CATEGORY_LABELS[bill.category], billedOn: day(bill.billedOn), bookkeepingAmount: money(bill.amount), invoiceNo: bill.invoiceNo } });
    return { ok: true, message: "Bookkeeping bill removed." };
  });
}
