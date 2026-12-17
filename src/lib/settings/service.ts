import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { hasRole } from "@/lib/permissions";
import { DEFAULT_SETTINGS, MANAGE_SETTINGS, type Settings, settingsSchema } from "@/lib/settings/schema";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

export async function getSettings(): Promise<Settings> {
  const row = await db.firmSettings.findUnique({ where: { id: "firm" }, select: { values: true } });
  return { ...DEFAULT_SETTINGS, ...(row?.values as Partial<Settings> | undefined) };
}

export async function saveSettings(actor: Actor, input: unknown): Promise<Result> {
  if (!hasRole(actor.role, MANAGE_SETTINGS)) return { ok: false, error: "Only the Master Admin changes settings." };
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const before = await getSettings();
  const values = parsed.data as Settings;
  const changed = (Object.keys(values) as (keyof Settings)[]).filter((key) => values[key] !== before[key]);
  if (changed.length === 0) return { ok: true, message: "Nothing changed." };

  await db.$transaction(async (tx) => {
    await tx.firmSettings.upsert({
      where: { id: "firm" },
      create: { id: "firm", values, updatedById: actor.id },
      update: { values, updatedById: actor.id },
    });
    await recordAudit(tx, {
      action: "SETTINGS_CHANGED",
      actorId: actor.id,
      entityType: "Settings",
      entityId: "firm",
      changes: Object.fromEntries(changed.map((key) => [key, { from: before[key], to: values[key] }])),
    });
  });
  return { ok: true, message: "Settings saved. They apply from the next reminder check." };
}
