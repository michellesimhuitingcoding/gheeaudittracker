import type { TaxForm } from "@/generated/prisma/enums";
import { TAX_FORM_LABELS, daysUntil, dueTone } from "@/lib/tax/forms";

type OpenTaxJob = { form: TaxForm; title: string; dueDate: Date | null };

export const taxFormName = (job: { form: TaxForm; title: string }) =>
  job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form];

const dayText = (days: number) => (days < 0 ? `${-days} days overdue` : days === 0 ? "due today" : `${days} days left`);

// The tax job to watch on a client: the open one due soonest (jobs with no date come last).
// `jobs` are the client's open tax jobs. Dates are YYYY-MM-DD in Malaysia time.
export function nextTaxDue<T extends OpenTaxJob>(jobs: readonly T[], today: string) {
  if (jobs.length === 0) return null;
  const sorted = [...jobs].sort(
    (a, b) => (a.dueDate?.getTime() ?? Number.POSITIVE_INFINITY) - (b.dueDate?.getTime() ?? Number.POSITIVE_INFINITY),
  );
  const next = sorted[0];
  const more = jobs.length - 1;
  if (!next.dueDate) return { job: next, name: taxFormName(next), due: null, text: "No due date", tone: dueTone(null), more };
  const days = daysUntil(next.dueDate.toISOString().slice(0, 10), today);
  return { job: next, name: taxFormName(next), due: next.dueDate, text: dayText(days), tone: dueTone(days), more };
}
