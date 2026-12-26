import { z } from "zod";
import { optionalHours, optionalText } from "@/lib/stage-fields";
import { FormEService, HasEmployees, TaxEaStatus, TaxForm, TaxStage } from "@/generated/prisma/enums";

const note = (label: string) =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .min(1, { error: `${label} is required.` })
    .max(2000, { error: `${label} is too long.` });

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : undefined;
};

export const createTaxJobSchema = z
  .object({
    form: z.enum(TaxForm, { error: "Choose the form." }),
    year: z.coerce
      .number({ error: "Enter the year." })
      .int({ error: "Enter the year." })
      .min(2000, { error: "Enter a year from 2000." })
      .max(2100, { error: "Enter a year up to 2100." }),
    title: z.string().trim().max(120, { error: "Title is too long." }).optional().transform((v) => v ?? ""),
    // The financial period's year end, for a period the company's current year end does not give.
    periodEnd: z
      .string()
      .optional()
      .transform((value) => (value ? value : null))
      .refine((value) => value === null || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))), { error: "Choose a date." }),
    noticeDate: z
      .string()
      .optional()
      .transform((value) => (value ? value : null))
      .refine((value) => value === null || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))), {
        error: "Choose a date.",
      }),
  })
  .superRefine((job, ctx) => {
    if (job.form === "OTHER" && !job.title) {
      ctx.addIssue({ code: "custom", path: ["title"], message: "Name the tax service." });
    }
    if (job.form === "FORM_Q" && !job.noticeDate) {
      ctx.addIssue({ code: "custom", path: ["noticeDate"], message: "Enter the date on the assessment notice." });
    }
  })
  .transform((job) => ({
    ...job,
    title: job.form === "OTHER" ? job.title : "",
    noticeDate: job.form === "FORM_Q" || job.form === "FORM_N" ? job.noticeDate : null,
  }));

export const taxStageChangeSchema = z.object({
  fromStage: z.enum(TaxStage, { error: "Refresh the page and try again." }),
  // Asked for when the move is the submission of the form.
  submittedOn: z.string().optional(),
  progressNote: optionalText("Progress note"),
  hours: optionalHours,
  nextAction: optionalText("Next action"),
  reviewNote: z
    .string()
    .trim()
    .max(2000, { error: "Review note is too long." })
    .optional()
    .transform((value) => (value ? value : null)),
  // A reviewer with nothing to raise ticks this instead of typing a note.
  noReviewPoints: z.string().optional().transform((value) => value === "on"),
  // A Master Admin moving the job for the staff who normally would says why.
  // Enterprise and sole proprietor Form B: the preparer confirms the figures were reconciled to the books when handing over for review.
  reconciled: z.string().optional().transform((value) => value === "on" || value === "true"),
  rescueReason: z.string().trim().max(200, { error: "Keep the reason under 200 characters." }).optional().transform((value) => (value ? value : null)),
});

export const dueDateSchema = z.object({
  dueDate: z
    .string({ error: "Choose a date." })
    .refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), {
      error: "Choose a date.",
    }),
  reason: note("Reason"),
});

export const taxExtrasSchema = z.object({
  eaStatus: z.enum(TaxEaStatus, { error: "Choose the EA status." }),
  hasRentalIncome: z.boolean(),
  rentalStatementDone: z.boolean(),
});

export const formESchema = z.object({
  hasEmployees: z.enum(HasEmployees, { error: "Choose Yes, No or Not checked." }),
  employerENo: z
    .string()
    .trim()
    .max(30, { error: "E number is too long." })
    .optional()
    .transform((value) => (value ? value : null)),
  formEService: z
    .enum(FormEService)
    .or(z.literal(""))
    .transform((value) => (value ? value : null)),
});

export const revisionAnswerSchema = z.object({
  answer: z.enum(["REVISED", "NO_CHANGE"], { error: "Choose an answer." }),
  // A revision is recorded with the day it was submitted, and any time spent on it.
  submittedOn: z.string().optional(),
  hours: z.string().optional(),
});

export const revisionDateSchema = z.object({
  dueOn: z
    .string({ error: "Choose a date." })
    .refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), {
      error: "Choose a date.",
    }),
});

export const revisionAnswerFormValues = (formData: FormData) => ({
  answer: text(formData, "answer"),
  submittedOn: text(formData, "submittedOn"),
  hours: text(formData, "hours"),
});

export const taxStageFormValues = (formData: FormData) => ({
  fromStage: text(formData, "fromStage"),
  progressNote: text(formData, "progressNote"),
  hours: text(formData, "hours"),
  nextAction: text(formData, "nextAction"),
  reviewNote: text(formData, "reviewNote"),
  noReviewPoints: text(formData, "noReviewPoints"),
  rescueReason: text(formData, "rescueReason"),
  reconciled: text(formData, "reconciled"),
  submittedOn: text(formData, "submittedOn"),
});

export const dueDateFormValues = (formData: FormData) => ({
  dueDate: text(formData, "dueDate"),
  reason: text(formData, "reason"),
});

export const taxExtrasFormValues = (formData: FormData) => ({
  eaStatus: text(formData, "eaStatus"),
  hasRentalIncome: formData.get("hasRentalIncome") === "on",
  rentalStatementDone: formData.get("rentalStatementDone") === "on",
});

export const formEFormValues = (formData: FormData) => ({
  hasEmployees: text(formData, "hasEmployees"),
  employerENo: text(formData, "employerENo"),
  formEService: text(formData, "formEService") ?? "",
});
