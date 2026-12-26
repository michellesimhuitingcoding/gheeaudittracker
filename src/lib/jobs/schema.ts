import { z } from "zod";
import { AuditStage } from "@/generated/prisma/enums";
import { optionalHours, optionalText } from "@/lib/stage-fields";

// WORKFLOW.md §7 stage change gate.
export const stageChangeSchema = z.object({
  // The stage the form was showing, so two people cannot move the job at once.
  fromStage: z
    .enum(AuditStage)
    .or(z.literal(""))
    .transform((value) => (value ? value : null)),
  progressNote: optionalText("Progress note"),
  hours: optionalHours,
  nextAction: optionalText("Next action"),
  reviewNote: z
    .string()
    .trim()
    .max(2000, { error: "Review note is too long." })
    .optional()
    .transform((value) => (value ? value : null)),
  // A reviewer with nothing to raise ticks this instead of typing a note (audit jobs, approved 26/12/2026).
  noReviewPoints: z.string().optional().transform((value) => value === "on"),
  // A Master Admin moving the job for the staff who normally would says why.
  rescueReason: z.string().trim().max(200, { error: "Keep the reason under 200 characters." }).optional().transform((value) => (value ? value : null)),
});

export const createJobSchema = z.object({
  year: z.coerce
    .number({ error: "Enter the financial year." })
    .int({ error: "Enter the financial year." })
    .min(2000, { error: "Enter a year from 2000." })
    .max(2100, { error: "Enter a year up to 2100." }),
  // The financial period's year end, when it is not the one the company's current year end gives (a short period, or one
  // from before a change of year end).
  periodEnd: z
      .string()
      .optional()
      .transform((value) => (value ? value : null))
      .refine((value) => value === null || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))), { error: "Choose a date." }),
});

export function stageChangeFormValues(formData: FormData) {
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : undefined;
  };
  return {
    fromStage: text("fromStage") ?? "",
    progressNote: text("progressNote"),
    hours: text("hours"),
    nextAction: text("nextAction"),
    reviewNote: text("reviewNote"),
    noReviewPoints: text("noReviewPoints"),
    rescueReason: text("rescueReason"),
  };
}
