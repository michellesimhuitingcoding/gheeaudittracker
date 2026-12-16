import { z } from "zod";
import { ClosureStage, ClosureType } from "@/generated/prisma/enums";

const dateText = (label: string) =>
  z
    .string({ error: `${label} is required.` })
    .refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), {
      error: `Choose the ${label.toLowerCase()}.`,
    });

const optionalDate = (label: string) =>
  z
    .string()
    .optional()
    .transform((value) => (value ? value : null))
    .refine((value) => value === null || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))), {
      error: `Choose the ${label.toLowerCase()}.`,
    });

const optionalText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `${label} is too long.` })
    .optional()
    .transform((value) => (value ? value : null));

export const createClosureSchema = z.object({
  clientId: z.string({ error: "Choose a client." }).min(1, { error: "Choose a client." }),
  type: z.enum(ClosureType, { error: "Choose strike off or winding up." }),
  applicationDate: dateText("Application date"),
  cessationDate: optionalDate("Cessation date"),
  notes: optionalText("Notes", 4000),
});

export const closureDetailsSchema = z.object({
  applicationDate: dateText("Application date"),
  cessationDate: optionalDate("Cessation date"),
  ssmReference: optionalText("SSM reference", 100),
  lhdnClearanceRef: optionalText("LHDN clearance reference", 100),
  gazetteDate: optionalDate("Gazette date"),
  liquidatorName: optionalText("Liquidator name", 200),
  notes: optionalText("Notes", 4000),
});

export const closureMoveSchema = z.object({
  fromStage: z.enum(ClosureStage, { error: "Stage is missing." }),
  note: optionalText("Note", 2000),
});

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : undefined;
};

export const createClosureFormValues = (formData: FormData) => ({
  clientId: text(formData, "clientId"),
  type: text(formData, "type"),
  applicationDate: text(formData, "applicationDate"),
  cessationDate: text(formData, "cessationDate"),
  notes: text(formData, "notes"),
});

export const closureDetailsFormValues = (formData: FormData) => ({
  applicationDate: text(formData, "applicationDate"),
  cessationDate: text(formData, "cessationDate"),
  ssmReference: text(formData, "ssmReference"),
  lhdnClearanceRef: text(formData, "lhdnClearanceRef"),
  gazetteDate: text(formData, "gazetteDate"),
  liquidatorName: text(formData, "liquidatorName"),
  notes: text(formData, "notes"),
});

export const closureMoveFormValues = (formData: FormData) => ({
  fromStage: text(formData, "fromStage"),
  note: text(formData, "note"),
});
