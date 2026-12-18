import { z } from "zod";
import { TimesheetCategory } from "@/generated/prisma/enums";
import { COUNT_CATEGORIES } from "@/lib/counts/kinds";
import { todayInMyt } from "@/lib/format";
import { NO_JOB_CATEGORIES } from "@/lib/timesheet/permissions";

// Most hours a person can log across one day.
export const MAX_HOURS_PER_DAY = 24;

export const timesheetEntrySchema = z
  .object({
    date: z
      .string({ error: "Choose a date." })
      .transform((value, ctx) => {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
        if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
          ctx.addIssue({ code: "custom", message: "Choose a date." });
          return z.NEVER;
        }
        if (value > todayInMyt()) {
          ctx.addIssue({ code: "custom", message: "You cannot log time for a future date." });
          return z.NEVER;
        }
        return date;
      }),
    category: z.enum(TimesheetCategory, { error: "Choose a category." }),
    jobId: z
      .string()
      .optional()
      .transform((value) => (value ? value : null)),
    // Admin work for a closed company: logged as Work, with no job (the form sends "client:<id>").
    clientId: z
      .string()
      .optional()
      .transform((value) => (value ? value : null)),
    // A tax job instead of an audit job (the form sends "tax:<id>" in the job box).
    taxJobId: z
      .string()
      .optional()
      .transform((value) => (value ? value : null)),
    hours: z.coerce
      .number({ error: "Enter the hours." })
      .gt(0, { error: "Hours must be more than 0." })
      .max(MAX_HOURS_PER_DAY, { error: `Hours cannot be more than ${MAX_HOURS_PER_DAY}.` })
      .refine((hours) => Math.abs(hours * 100 - Math.round(hours * 100)) < 1e-6, {
        error: "Use at most 2 decimal places.",
      }),
    // Ticked when a Manager, Partner or Admin covers a file they are not assigned to.
    includeAllFirm: z
      .union([z.boolean(), z.string()])
      .optional()
      .transform((value) => value === true || value === "on" || value === "true"),
    aiAssisted: z
      .union([z.boolean(), z.string()])
      .optional()
      .transform((value) => value === true || value === "on" || value === "true"),
    note: z
      .string()
      .trim()
      .max(2000, { error: "Note is too long." })
      .optional()
      .transform((value) => (value ? value : null)),
  })
  .superRefine((entry, ctx) => {
    if (!NO_JOB_CATEGORIES.includes(entry.category) && !entry.jobId && !entry.taxJobId && !entry.clientId) {
      ctx.addIssue({ code: "custom", path: ["jobId"], message: "Choose a job." });
    }
    if (COUNT_CATEGORIES.includes(entry.category) && entry.taxJobId) {
      ctx.addIssue({ code: "custom", path: ["jobId"], message: "Counts are logged to an audit job." });
    }
    if (entry.clientId && (entry.jobId || entry.taxJobId)) {
      ctx.addIssue({ code: "custom", path: ["jobId"], message: "Choose one job." });
    }
    if (entry.clientId && entry.category !== "WORK") {
      ctx.addIssue({ code: "custom", path: ["category"], message: "Admin work for a company is logged as Work." });
    }
    if (entry.jobId && entry.taxJobId) {
      ctx.addIssue({ code: "custom", path: ["jobId"], message: "Choose one job." });
    }
    if (["WORK", "OT", "INTERNAL_AI_OPS"].includes(entry.category) && !entry.note) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Describe what you did." });
    }
  })
  // Training/CPD and Admin & Internal Ops are never charged to a job.
  .transform((entry) => (NO_JOB_CATEGORIES.includes(entry.category) ? { ...entry, jobId: null, taxJobId: null, clientId: null } : entry));

export type TimesheetEntryInput = z.infer<typeof timesheetEntrySchema>;

export function timesheetFormValues(formData: FormData) {
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : undefined;
  };
  // One job box holds both kinds of job: "tax:<id>" is a tax job.
  const job = text("jobId") ?? "";
  const isTax = job.startsWith("tax:");
  const isClient = job.startsWith("client:");
  return {
    date: text("date"),
    category: text("category"),
    jobId: isTax || isClient ? "" : job,
    taxJobId: isTax ? job.slice(4) : "",
    clientId: isClient ? job.slice(7) : "",
    hours: text("hours"),
    note: text("note"),
    aiAssisted: text("aiAssisted"),
    includeAllFirm: text("includeAllFirm"),
  };
}
