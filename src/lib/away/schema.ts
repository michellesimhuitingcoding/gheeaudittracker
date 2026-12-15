import { z } from "zod";
import { isoDate } from "@/lib/deadlines";
import type { Role } from "@/generated/prisma/enums";
import { MANAGER_ROLES } from "@/lib/roles";

// Who sees the staff directory, and who may mark someone away.
export const VIEW_STAFF_DIRECTORY: readonly Role[] = ["ADMIN", "MASTER_ADMIN", "PARTNER", ...MANAGER_ROLES];
export const SET_AWAY: readonly Role[] = VIEW_STAFF_DIRECTORY;

export const MAX_REASON_LENGTH = 60;

const date = (message: string) =>
  z
    .string({ error: message })
    .refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && isoDate(new Date(value)) === value, {
      error: message,
    })
    .transform((value) => new Date(`${value}T00:00:00Z`));

export function awaySchema(today: Date) {
  return z
    .object({
      from: date("Choose the first day away."),
      to: date("Choose the last day away."),
      reason: z
        .string({ error: "Enter a reason." })
        .trim()
        .min(1, { error: "Enter a reason." })
        .max(MAX_REASON_LENGTH, { error: `Keep the reason to ${MAX_REASON_LENGTH} characters.` }),
    })
    .superRefine(({ from, to }, ctx) => {
      if (to < from) ctx.addIssue({ code: "custom", path: ["to"], message: "The last day cannot be before the first." });
      else if (to < today) ctx.addIssue({ code: "custom", path: ["to"], message: "The last day cannot be in the past." });
    });
}
