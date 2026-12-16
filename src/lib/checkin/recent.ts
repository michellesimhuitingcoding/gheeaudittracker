import { daysSince } from "@/lib/checkin/activity";

// "Chong today, Ben 3 days ago": the latest day each person worked on a job, newest first.
export function recentWorkText(rows: { name: string; date: Date }[], now = new Date()): string {
  const latest = new Map<string, Date>();
  for (const row of rows) {
    const seen = latest.get(row.name);
    if (!seen || row.date > seen) latest.set(row.name, row.date);
  }
  const parts = [...latest.entries()]
    .sort((a, b) => b[1].getTime() - a[1].getTime() || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([name, date]) => {
      const days = daysSince(date, now);
      return `${name} ${days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`}`;
    });
  return parts.length > 0 ? `Worked on by ${parts.join(", ")}.` : "Nobody has worked on this yet.";
}
