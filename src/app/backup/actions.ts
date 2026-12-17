"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { createBackup } from "@/lib/backup/service";
import { MANAGE_BACKUPS } from "@/lib/backup/permissions";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { hasRole } from "@/lib/permissions";

export async function backUpNowAction(): Promise<FormState> {
  const actor = await requireStaff();
  if (!hasRole(actor.role, MANAGE_BACKUPS)) return { ok: false, error: "Only the Master Admin makes backups." };
  let name: string;
  try {
    name = await createBackup();
  } catch (error) {
    process.emitWarning(`Backup failed. ${error}`);
    return { ok: false, error: "The backup could not be made. Check the backup steps in OFFICE-SETUP.md." };
  }
  await recordAudit(db, { action: "BACKUP_CREATED", actorId: actor.id, entityType: "Backup", entityId: name });
  revalidatePath("/backup");
  return { ok: true, message: "Backup made." };
}
