import type { Role } from "@/generated/prisma/enums";

// WORKFLOW.md §4: backup belongs to the Master Admin.
export const MANAGE_BACKUPS: readonly Role[] = ["MASTER_ADMIN"];
