import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { saveTeam, teamProblem, teamSchema } from "@/lib/clients/team";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { canCreateAuditJob } from "@/lib/jobs/service";
import { notifyAssignedTeam } from "@/lib/notifications/service";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// The client's Manager changes who handles the work from the job page. It is saved on the client.
export async function assignJobTeam(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = teamSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose who handles the job." };
  const team = parsed.data;

  return db.$transaction(
    async (tx) => {
      const job = await tx.auditJob.findUnique({
        where: { id: jobId },
        include: { client: { include: { assignedStaff: { select: { staffId: true } } } } },
      });
      if (!job) return { ok: false, error: "Audit job not found." };
      if (!canCreateAuditJob(actor, job.client)) return { ok: false, error: "Only the client's Manager can assign staff to this job." };
      const problem = await teamProblem(tx, team, job.client);
      if (problem) return { ok: false, error: problem };

      await saveTeam(tx, actor.id, job.clientId, team, job.client);
      const before = new Set([job.client.seniorId, ...job.client.assignedStaff.map((row) => row.staffId)]);
      const added = [team.seniorId, ...team.assignedStaffIds].filter((id) => id && !before.has(id));
      await notifyAssignedTeam(tx, actor.id, job.client, added);
      return { ok: true, message: "Saved." };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
