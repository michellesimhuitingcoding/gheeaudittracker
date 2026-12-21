import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";

export const MANAGE_SETTINGS: readonly Role[] = ["MASTER_ADMIN"];

// The number settings. 0 switches that reminder off.
export const NUMBER_SETTINGS = {
  deadlineFirstDays: { label: "First deadline reminder, days before", initial: 7, max: 90 },
  deadlineUrgentDays: { label: "Urgent deadline reminder, days before (the Manager is added)", initial: 1, max: 30 },
  noUpdateManagerDays: { label: "Audit with no update: tell the Manager after (days)", initial: 7, max: 365 },
  noUpdatePartnerDays: { label: "Audit with no update: tell the Partner after (days)", initial: 21, max: 365 },
  quietDays: { label: "Quiet tax job: warn the person in charge after (days)", initial: 14, max: 60 },
  quietManagerExtraDays: { label: "Quiet tax job: then tell the Manager after (days more)", initial: 7, max: 60 },
  openJobsMonthsAhead: { label: "List a company under Open jobs this many months before its year end", initial: 6, max: 12, min: 1 },
  planningHorizonMonths: { label: "Job Planning looks ahead this many months (plans can be saved for year ends within it)", initial: 18, max: 36, min: 1 },
  otSubmissionDay: { label: "Overtime submission deadline, day of each month", initial: 6, max: 28 },
  ssmAnnualReturnDays: { label: "Annual return: days after the incorporation anniversary", initial: 30, max: 90, min: 1 },
  ssmCircularMonths: { label: "Financial statements circulated within (months after year end)", initial: 6, max: 12, min: 1 },
  ssmLodgeDays: { label: "Financial statements lodged: days after circulation", initial: 30, max: 90, min: 1 },
} as const;

export const FLAG_SETTINGS = {
  overdueNotice: { label: "Remind when a deadline is overdue", initial: true },
  overdueCopyPartner: { label: "Copy the Partner on overdue deadlines", initial: false },
  popups: { label: "Popup and chime for new notifications", initial: true },
  skipNonWorkingDays: { label: "Send no reminders on weekends and public holidays", initial: false },
  dailyBackup: { label: "Back up the database every day", initial: true },
} as const;

export const REPEAT_CHOICES = [0, 1, 3, 7] as const;

type NumberKey = keyof typeof NUMBER_SETTINGS;
type FlagKey = keyof typeof FLAG_SETTINGS;
export type Settings = Record<NumberKey, number> & Record<FlagKey, boolean> & { overdueEveryDays: number };

export const NUMBER_KEYS = Object.keys(NUMBER_SETTINGS) as NumberKey[];
export const FLAG_KEYS = Object.keys(FLAG_SETTINGS) as FlagKey[];

export const DEFAULT_SETTINGS = {
  ...Object.fromEntries(NUMBER_KEYS.map((key) => [key, NUMBER_SETTINGS[key].initial])),
  ...Object.fromEntries(FLAG_KEYS.map((key) => [key, FLAG_SETTINGS[key].initial])),
  overdueEveryDays: 0,
} as Settings;

const days = (max: number, min = 0) =>
  z
    .string({ error: "Enter a number of days." })
    .trim()
    .regex(/^\d+$/, { error: "Enter a whole number of days (0 switches it off)." })
    .transform(Number)
    .refine((value) => value <= max, { error: `No more than ${max}.` })
    .refine((value) => value >= min, { error: `At least ${min}.` });

export const settingsSchema = z
  .object({
    ...(Object.fromEntries(NUMBER_KEYS.map((key) => [key, days(NUMBER_SETTINGS[key].max, "min" in NUMBER_SETTINGS[key] ? (NUMBER_SETTINGS[key] as { min: number }).min : 0)])) as Record<NumberKey, ReturnType<typeof days>>),
    ...(Object.fromEntries(FLAG_KEYS.map((key) => [key, z.boolean()])) as Record<FlagKey, z.ZodBoolean>),
    overdueEveryDays: z.coerce.number().refine((value) => (REPEAT_CHOICES as readonly number[]).includes(value), { error: "Choose how often." }),
  })
  .refine((value) => !value.deadlineFirstDays || value.deadlineFirstDays > value.deadlineUrgentDays, {
    path: ["deadlineFirstDays"],
    error: "Must be more than the urgent reminder.",
  })
  .refine((value) => !value.noUpdatePartnerDays || value.noUpdatePartnerDays >= value.noUpdateManagerDays, {
    path: ["noUpdatePartnerDays"],
    error: "The Partner cannot be told before the Manager.",
  });
