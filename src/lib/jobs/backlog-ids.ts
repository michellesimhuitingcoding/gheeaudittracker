import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { backlogYears } from "@/lib/jobs/backlog";

// Which audit jobs of these companies are backlog years (the same rule the company's page uses).
export async function backlogJobIds(clientIds: readonly string[], now = new Date()): Promise<Set<string>> {
  if (clientIds.length === 0) return new Set();
  const clients = await db.client.findMany({
    where: { id: { in: [...new Set(clientIds)] } },
    select: { fyeDay: true, fyeMonth: true, auditJobs: { where: { archivedAt: null }, select: { id: true, year: true, stage: true, period: { select: { endsOn: true } } } } },
  });
  const today = todayInMyt(now);
  return new Set(
    clients.flatMap((client) => {
      const jobs = client.auditJobs.map((job) => ({ id: job.id, year: job.year, stage: job.stage, endsOn: job.period?.endsOn.toISOString().slice(0, 10) }));
      const years = backlogYears(client, jobs, today);
      return jobs.filter((job) => years.includes(job.year)).map((job) => job.id);
    }),
  );
}
