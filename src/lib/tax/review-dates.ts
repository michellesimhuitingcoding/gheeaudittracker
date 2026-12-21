import { db } from "@/lib/db";
import { cp204DueFor } from "@/lib/tax/basis";
import { calculateDueDate } from "@/lib/tax/forms";
import { effectiveBasis } from "@/lib/tax/service";

// CP204 and CP204B jobs whose stored calculated date is not the date the corrected rule gives now. READ-ONLY: nothing is changed.
// A person reviews each one. A date someone set by hand, or moved by an announced extension, is listed separately as "set by hand".
export type DateToReview = { jobId: string; clientId: string; clientName: string; form: "CP204" | "CP204B"; periodEnd: string; stored: string | null; expected: string | null; open: boolean; setByHand: boolean };

const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

export async function cp204DatesToReview(): Promise<DateToReview[]> {
  const jobs = await db.taxJob.findMany({
    where: { form: { in: ["CP204", "CP204B"] } },
    orderBy: [{ client: { name: "asc" } }, { periodEnd: "desc" }],
    select: { id: true, clientId: true, form: true, periodEnd: true, calculatedDueDate: true, dueDate: true, dueDateEditedAt: true, stage: true, basisStart: true, basisEnd: true, basisYa: true, client: { select: { name: true } } },
  });
  return db.$transaction(async (tx) => {
    const out: DateToReview[] = [];
    for (const job of jobs) {
      const end = iso(job.periodEnd)!;
      const expected = job.form === "CP204B" ? calculateDueDate("CP204B", end) : cp204DueFor(await effectiveBasis(tx, job));
      const stored = iso(job.calculatedDueDate);
      if (stored === expected) continue;
      out.push({ jobId: job.id, clientId: job.clientId, clientName: job.client.name, form: job.form as "CP204" | "CP204B", periodEnd: end, stored, expected, open: job.stage !== "DONE" && job.stage !== "DESPATCH", setByHand: job.dueDateEditedAt !== null });
    }
    return out;
  });
}
