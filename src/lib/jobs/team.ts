import { Prisma } from "@/generated/prisma/client";
import { JOINT_NOW, managerIdsOf } from "@/lib/clients/manager-of";
import type { Role } from "@/generated/prisma/enums";
import { saveTeam, teamProblem, teamSchema } from "@/lib/clients/team";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { canCreateAuditJob } from "@/lib/jobs/service";
import { syncRetainedAccess } from "@/lib/periods/access";
import { snapshotTeam } from "@/lib/periods/team";
import { notifyAssignedTeam } from "@/lib/notifications/service";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// The person in charge of a company may add assisting staff to its jobs.
export const canAddAssistingStaff = (actor: Actor, client: { seniorId: string | null }): boolean => client.seniorId === actor.id;

// The client's Manager is told, as an FYI, who the person in charge brought in.
async function tellManager(tx: Prisma.TransactionClient, actorId: string, client: { id: string; name: string; managerId: string | null; jointManagers?: { staffId: string }[] }, addedIds: string[]) {
  const told = managerIdsOf(client).filter((id) => id !== actorId);
  if (told.length === 0 || addedIds.length === 0) return;
  const names = (await tx.staff.findMany({ where: { id: { in: addedIds } }, select: { name: true } })).map((row) => row.name).sort();
  const actor = await tx.staff.findUnique({ where: { id: actorId }, select: { name: true } });
  await tx.notification.createMany({
    data: told.map((recipientId) => ({ recipientId, clientId: client.id, kind: "JOB_ASSIGNED" as const, message: `${actor?.name ?? "The person in charge"} added ${names.join(", ")} to ${client.name}` })),
  });
}

const withTeam = { include: { client: { include: { assignedStaff: { select: { staffId: true, retainedForPeriodId: true } }, jointManagers: JOINT_NOW } } } } as const;

// The client's Manager changes who handles the work from an audit or tax job page. It is saved on the client.
export async function assignJobTeam(actor: Actor, target: { jobId: string } | { taxJobId: string }, input: unknown): Promise<Result> {
  const parsed = teamSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose who handles the job." };
  const team = parsed.data;

  return db.$transaction(
    async (tx) => {
      const job =
        "jobId" in target
          ? await tx.auditJob.findUnique({ where: { id: target.jobId }, ...withTeam })
          : await tx.taxJob.findUnique({ where: { id: target.taxJobId }, ...withTeam });
      if (!job) return { ok: false, error: "Job not found." };
      const manager = canCreateAuditJob(actor, job.client);
      const pic = !manager && canAddAssistingStaff(actor, job.client);
      if (!manager && !pic) return { ok: false, error: "Only the client's Manager or person in charge can assign staff to this job." };
      // The standing team only: people kept on for an older unfinished job are not part of what is being edited here.
      const kept = new Set(job.client.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staffId));
      // The person in charge can add helpers but not change who is in charge or take anyone off.
      if (pic && (team.seniorId !== job.client.seniorId || [...kept].some((id) => !team.assignedStaffIds.includes(id)))) {
        return { ok: false, error: "The person in charge can add assisting staff. To change or remove anyone, ask the client's Manager." };
      }
      const problem = await teamProblem(tx, team, job.client);
      if (problem) return { ok: false, error: problem };

      // Changing the team from a job page is a deliberate change for that job: its own period takes the new team (written down as a
      // handover), while the company's other unfinished periods keep theirs so nobody loses an older job by mistake.
      await saveTeam(tx, actor.id, job.clientId, team, job.client, job.periodId);
      if (job.periodId) {
        await snapshotTeam(tx, job.clientId, job.periodId, "HANDOVER", actor.id);
        await syncRetainedAccess(tx, job.clientId, actor.id);
      }
      const before = new Set([job.client.seniorId, ...kept]);
      const added = [team.seniorId, ...team.assignedStaffIds].filter((id) => id && !before.has(id));
      await notifyAssignedTeam(tx, actor.id, job.client, added);
      if (pic) await tellManager(tx, actor.id, job.client, added);
      return { ok: true, message: "Saved." };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
