import { z } from "zod";

// Stage moves are quick: the note, the hours and the next action are all optional. When they are
// left empty the move writes a plain default ("Moved to ..."), so the history still reads sensibly.
export const optionalText = (label: string) =>
  z
    .string()
    .trim()
    .max(2000, { error: `${label} is too long.` })
    .optional()
    .transform((value) => (value ? value : null));

// Hours spent, if the person wants to put them on the move. Time normally goes in through the
// Quick update or the timesheet, so blank means none.
export const optionalHours = z
  .union([z.string(), z.number()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value === "") return 0;
    const hours = Number(value);
    if (!Number.isFinite(hours) || hours < 0) {
      ctx.addIssue({ code: "custom", message: "Enter the hours spent, or leave it empty." });
      return z.NEVER;
    }
    if (hours > 999.99) {
      ctx.addIssue({ code: "custom", message: "Hours must be under 1,000." });
      return z.NEVER;
    }
    if (Math.abs(hours * 100 - Math.round(hours * 100)) > 1e-6) {
      ctx.addIssue({ code: "custom", message: "Use at most 2 decimal places." });
      return z.NEVER;
    }
    return hours;
  });
